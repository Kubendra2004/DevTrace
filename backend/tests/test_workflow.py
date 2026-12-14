import asyncio
import time

import httpx
import jwt
import pytest
from sqlalchemy import func, select

from app.core.database import write
from app.main import create_app
from app.models.v1 import endpoints, history, results, users
from app.workers.monitor import claim, prune, run_check
from tests.fixture_service import fixture_executor

pytestmark = pytest.mark.anyio


async def test_shared_concurrency_and_quota(env):
    app, client = env
    auth = await account(client, "quota")
    path = await project(client, auth) + "/playground/execute"
    # Saturate the same three slots that the API and scheduler acquire.
    for _ in range(3):
        await app.state.slots.acquire()
    try:
        busy = await client.post(
            path, headers=auth, json={"url": "https://fixture.example/ok"}
        )
        assert busy.status_code == 429
    finally:
        for _ in range(3):
            app.state.slots.release()
    for _ in range(29):
        assert (
            await client.post(
                path, headers=auth, json={"url": "https://fixture.example/ok"}
            )
        ).status_code == 200
    assert (
        await client.post(
            path, headers=auth, json={"url": "https://fixture.example/ok"}
        )
    ).status_code == 429


async def test_analytics_range_and_interpolated_percentile(env):
    app, client = env
    auth = await account(client, "analytics")
    path = await project(client, auth)
    monitor = await client.post(
        path + "/endpoints",
        headers=auth,
        json={"name": "Latency", "url": "https://fixture.example/ok", "active": False},
    )
    with write(app.state.db) as conn:
        for index, latency in enumerate([5, 20, 30, 50]):
            conn.execute(
                results.insert().values(
                    id=str(index),
                    slot=str(index),
                    endpoint_id=monitor.json()["id"],
                    created=100 + index,
                    latency=latency,
                    size=1,
                    success=index != 2,
                    health="degraded" if index == 2 else "operational",
                )
            )
    data = (
        await client.get(path + "/analytics?start=100&end=103", headers=auth)
    ).json()
    assert (
        data["checks"] == 3
        and data["average"] == 18.33
        and data["p95"] == 29
        and data["failure_rate"] == 33.33
    )
    assert sum(bucket["checks"] for bucket in data["series"]) == 3
    assert (
        await client.get(path + "/analytics?start=104&end=105", headers=auth)
    ).json()["p95"] is None
    assert (
        await client.get(path + "/analytics?start=105&end=104", headers=auth)
    ).status_code == 422


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
async def env(tmp_path):
    app = create_app(tmp_path, fixture_executor(), schedule=False)
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            base_url="http://localhost", transport=httpx.ASGITransport(app=app)
        ) as c,
    ):
        yield app, c


async def account(c, name):
    r = await c.post(
        "/api/v1/auth/register",
        json={"email": name + "@example.com", "password": "local-test-password"},
    )
    assert r.status_code == 201, r.text
    return {"Authorization": "Bearer " + r.json()["access_token"]}


async def project(c, auth):
    r = await c.post("/api/v1/projects", headers=auth, json={"name": "Billing"})
    assert r.status_code == 201, r.text
    return "/api/v1/projects/" + r.json()["id"]


async def test_accounts_and_replay(env):
    app, c = env
    a = await account(c, "owner")
    with app.state.db.connect() as conn:
        assert conn.scalar(select(users.c.password)).startswith("$argon2id$")
    base = await project(c, a)
    assert (await c.get(base)).status_code == 401
    assert (
        await c.post(
            "/api/v1/auth/login",
            json={"email": "owner@example.com", "password": "incorrect-password"},
        )
    ).status_code == 401
    login = await c.post(
        "/api/v1/auth/login",
        json={"email": "owner@example.com", "password": "local-test-password"},
    )
    assert login.status_code == 200
    old = c.cookies.get("devtrace_refresh")
    valid = jwt.decode(
        login.json()["access_token"], app.state.keys.signing, algorithms=["HS256"]
    )
    expired = jwt.encode(
        {**valid, "exp": int(time.time()) - 1},
        app.state.keys.signing,
        algorithm="HS256",
    )
    assert (
        await c.get(base, headers={"Authorization": "Bearer " + expired})
    ).status_code == 401
    fresh = await c.post("/api/v1/auth/refresh")
    assert fresh.status_code == 200
    assert old != c.cookies.get("devtrace_refresh")
    replay = await c.post(
        "/api/v1/auth/refresh", headers={"cookie": "devtrace_refresh=" + old}
    )
    assert replay.status_code == 401
    assert (
        await c.get(
            base, headers={"Authorization": "Bearer " + fresh.json()["access_token"]}
        )
    ).status_code == 401
    other = await account(c, "other")
    assert (await c.get(base, headers=other)).status_code == 404
    assert (await c.delete(base, headers=other)).status_code == 404
    assert (await c.patch(base, headers=a, json={"name": "Renamed"})).json()[
        "name"
    ] == "Renamed"
    assert (await c.post("/api/v1/auth/logout")).status_code == 204
    assert (await c.get("/api/v1/projects", headers=other)).status_code == 401


async def test_rate_origin_and_limits(env):
    _, c = env
    data = {"email": "abc@example.com", "password": "123456789012"}
    assert (
        await c.post(
            "/api/v1/auth/register",
            headers={"origin": "https://other.example"},
            json=data,
        )
    ).status_code == 403
    assert (
        await c.post("/api/v1/auth/register", content=b"x" * 140000)
    ).status_code == 413
    responses = [await c.post("/api/v1/auth/login", json=data) for _ in range(21)]
    assert responses[-1].status_code == 429


async def test_monitoring_incident_recovery_and_pagination(env):
    app, c = env
    a = await account(c, "monitor")
    p = await project(c, a)

    async def get(path):
        response = await c.get(p + path, headers=a)
        assert response.status_code == 200, response.text
        return response.json()

    assert (await get("/analytics"))["uptime"] is None
    spec = {
        "name": "Ledger",
        "url": "https://fixture.example/cycle",
        "interval": 15,
        "failures": 2,
        "headers": {"Authorization": "Bearer private-fixture-credential"},
    }
    response = await c.post(p + "/endpoints", json=spec, headers=a)
    assert response.status_code == 201, response.text
    ep = response.json()["id"]
    assert "private-fixture-credential" not in response.text
    with app.state.db.connect() as conn:
        assert "private-fixture-credential" not in conn.scalar(
            select(endpoints.c.destination)
        )
    assert (await get("/analytics"))["health"]["unknown"] == 1
    job = claim(app.state)
    assert job and not claim(app.state, ep)
    await run_check(app.state, job)
    assert await run_check(app.state, job) is None
    assert (await get("/analytics"))["health"]["degraded"] == 1
    assert (
        await c.post(p + "/endpoints/" + ep + "/check", headers=a)
    ).status_code == 200
    opened = (await get("/incidents"))["items"]
    assert len(opened) == 1 and opened[0]["resolved"] is None
    assert (await get("/analytics"))["health"]["down"] == 1
    await c.post(p + "/endpoints/" + ep + "/check", headers=a)
    detail = await get("/incidents/" + opened[0]["id"])
    assert detail["resolved"] and len(detail["events"]) == 2
    metrics = await get("/analytics")
    assert (
        metrics["uptime"] == 33.33
        and metrics["p95"] == 25
        and metrics["checks"] == 3
        and metrics["active_incidents"] == 0
    )
    first = await get("/endpoints/" + ep + "/results?limit=1")
    second = await get("/endpoints/" + ep + "/results?limit=1&cursor=" + first["next"])
    assert first["items"][0]["id"] != second["items"][0]["id"]
    report = await get("/diagnostics/" + second["items"][0]["report_id"])
    assert report["symptom"] == "Service unavailable" and report["possible_causes"]
    other = await account(c, "visitor")
    for suffix in [
        "/endpoints/" + ep,
        "/incidents/" + opened[0]["id"],
        "/diagnostics/" + second["items"][0]["report_id"],
    ]:
        assert (await c.get(p + suffix, headers=other)).status_code == 404
    assert (
        await c.put(p + "/endpoints/" + ep, headers=a, json={**spec, "active": False})
    ).status_code == 200
    assert claim(app.state, ep) is None
    with write(app.state.db) as conn:
        conn.execute(results.update().values(created=time.time() - 40 * 86400))
    prune(app.state)
    assert (await get("/analytics"))["checks"] == 0 and len(
        (await get("/incidents"))["items"]
    ) == 1
    assert (await c.delete(p + "/endpoints/" + ep, headers=a)).status_code == 204
    assert (await get("/incidents"))["items"] == []
    assert (await c.delete(p, headers=a)).status_code == 204


async def test_playground_and_private_history(env):
    app, c = env
    a = await account(c, "tester")
    p = await project(c, a)
    for method in ("GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"):
        response = await c.post(
            p + "/playground/execute",
            headers=a,
            json={
                "url": "https://fixture.example/example?secret=omit",
                "method": method,
                "body": "example-private-input",
                "headers": {"X-Api-Key": "private-header"},
            },
        )
        assert response.status_code == 200, response.text
        assert response.json()["status"] == 200
    with app.state.db.connect() as conn:
        rows = conn.execute(select(history)).all()
        assert len(rows) == 7
        assert not any(
            word in str(rows)
            for word in ["secret=omit", "example-private-input", "private-header"]
        )
    denied = await c.post(
        p + "/playground/execute", headers=a, json={"url": "http://127.0.0.1"}
    )
    assert denied.status_code == 422


async def test_restart_and_expired_lease(tmp_path):
    app = create_app(tmp_path, fixture_executor(), schedule=False)
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            base_url="http://localhost", transport=httpx.ASGITransport(app=app)
        ) as c,
    ):
        a = await account(c, "restart")
        p = await project(c, a)
        ep = (
            await c.post(
                p + "/endpoints",
                headers=a,
                json={"name": "Restart", "url": "https://fixture.example/ok"},
            )
        ).json()["id"]
        job = claim(app.state, ep)
        assert job
        with write(app.state.db) as conn:
            conn.execute(endpoints.update().values(lease=time.time() - 1))
    app = create_app(tmp_path, fixture_executor(), schedule=True)
    async with app.router.lifespan_context(app):
        for _ in range(60):
            with app.state.db.connect() as conn:
                if conn.scalar(select(func.count()).select_from(results)):
                    break
            await asyncio.sleep(0.05)
        else:
            pytest.fail("Scheduler did not reclaim the expired lease")
        with app.state.db.connect() as conn:
            assert conn.scalar(select(endpoints.c.health)) == "operational"
