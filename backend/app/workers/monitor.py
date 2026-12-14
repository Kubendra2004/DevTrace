import asyncio
import json
import logging
import time

from sqlalchemy import or_, select

from app.core.database import uid, write
from app.models.v1 import (
    endpoints,
    events,
    history,
    incidents,
    reports,
    results,
    sessions,
)
from app.schemas.inputs import Execution
from app.services.diagnostics import diagnose

logger = logging.getLogger("devtrace.monitor")


def store_report(conn, diagnostic, **link):
    if not diagnostic:
        return None
    identifier = uid()
    conn.execute(
        reports.insert().values(id=identifier, payload=json.dumps(diagnostic), **link)
    )
    return identifier


def claim(state, identifier=None):
    now = time.time()
    with write(state.db) as conn:
        query = select(endpoints).where(
            endpoints.c.active.is_(True),
            or_(endpoints.c.claim.is_(None), endpoints.c.lease < now),
        )
        if identifier:
            query = query.where(endpoints.c.id == identifier)
        else:
            query = query.where(endpoints.c.due <= now)
        row = conn.execute(query.order_by(endpoints.c.due).limit(1)).mappings().first()
        if row is None:
            return None
        token = uid()
        conn.execute(
            endpoints.update()
            .where(endpoints.c.id == row["id"])
            .values(claim=token, lease=now + row["timeout"] + 15)
        )
        return dict(row), token


async def run_check(state, job):
    ep, token = job
    with state.db.connect() as conn:
        live = conn.scalar(
            select(endpoints.c.id).where(
                endpoints.c.id == ep["id"],
                endpoints.c.active.is_(True),
                endpoints.c.claim == token,
                endpoints.c.lease > time.time(),
            )
        )
    if live is None:
        return None
    target = state.keys.open(ep["destination"])
    spec = Execution(**target, method=ep["method"], timeout=ep["timeout"])
    result = await state.execute(spec)
    diagnostic = diagnose(result, ep["expected"], ep["threshold_ms"])
    success = result.error is None and result.status == ep["expected"]
    streak = 0 if success else ep["streak"] + 1
    health = (
        "operational"
        if not diagnostic
        else ("down" if streak >= ep["failures"] else "degraded")
    )
    now = time.time()
    identifier = uid()
    with write(state.db) as conn:
        updated = conn.execute(
            endpoints.update()
            .where(
                endpoints.c.id == ep["id"],
                endpoints.c.claim == token,
                endpoints.c.active.is_(True),
            )
            .values(
                claim=None,
                lease=None,
                health=health,
                streak=streak,
                due=now + ep["interval"],
            )
        )
        if not updated.rowcount:
            return None
        conn.execute(
            results.insert().values(
                id=identifier,
                endpoint_id=ep["id"],
                created=now,
                slot=token,
                status=result.status,
                latency=result.latency,
                size=result.size,
                success=success,
                health=health,
            )
        )
        store_report(conn, diagnostic, result_id=identifier)
        opened = conn.scalar(
            select(incidents.c.id).where(
                incidents.c.endpoint_id == ep["id"], incidents.c.resolved.is_(None)
            )
        )
        if health == "down" and not opened:
            opened = uid()
            conn.execute(
                incidents.insert().values(
                    id=opened,
                    endpoint_id=ep["id"],
                    opened=now,
                    reason=diagnostic["symptom"],
                )
            )
            conn.execute(
                events.insert().values(
                    id=uid(),
                    incident_id=opened,
                    created=now,
                    message=diagnostic["symptom"],
                )
            )
        elif health == "operational" and opened:
            conn.execute(
                incidents.update().where(incidents.c.id == opened).values(resolved=now)
            )
            conn.execute(
                events.insert().values(
                    id=uid(),
                    incident_id=opened,
                    created=now,
                    message="Recovered within the configured thresholds.",
                )
            )
    return identifier


def prune(state):
    cutoff = time.time() - state.retention * 86400
    with write(state.db) as conn:
        for table, col in [
            (results, results.c.created),
            (history, history.c.created),
            (sessions, sessions.c.expires),
        ]:
            boundary = time.time() if table is sessions else cutoff
            conn.execute(
                table.delete().where(
                    table.c.id.in_(select(table.c.id).where(col < boundary).limit(1000))
                )
            )


async def scheduler(state):
    next_cleanup = 0
    while True:
        job = None
        try:
            if time.monotonic() >= next_cleanup:
                prune(state)
                next_cleanup = time.monotonic() + 60
            async with state.slots:
                job = claim(state)
                if job:
                    await run_check(state, job)
        except Exception as error:  # noqa: BLE001 - keep the scheduler alive across failed jobs
            logger.error(
                '{"event":"scheduler_error","type":"%s","action":"retry_after_lease"}',
                type(error).__name__,
            )
        await asyncio.sleep(1 if job else 3)
