import json
import time
from typing import Annotated, Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func, or_, select

from app.api.auth import current
from app.core.database import uid, write
from app.models.v1 import (
    endpoints,
    events,
    history,
    incidents,
    projects,
    reports,
    results,
)
from app.repositories.workspace import endpoint, owned, page
from app.schemas import outputs as out
from app.schemas.inputs import Endpoint, Execution, Project
from app.services.analytics import summarize
from app.services.diagnostics import diagnose
from app.workers.monitor import claim, run_check, store_report

User = Annotated[str, Depends(current)]
Limit = Annotated[int, Query(ge=1, le=100)]
Cursor = Annotated[str | None, Query(max_length=256)]
router = APIRouter(prefix="/api/v1/projects", tags=["Workspace"])


def check_capacity(conn, table, column, key, limit):
    if (
        conn.scalar(select(func.count()).select_from(table).where(column == key))
        >= limit
    ):
        raise HTTPException(409, f"Limit of {limit} reached.")


def public_project(row):
    return {k: v for k, v in row.items() if k != "user_id"}


@router.get("", response_model=out.Page[out.ProjectView])
async def list_projects(
    req: Request, user: User, limit: Limit = 50, cursor: Cursor = None
):
    with req.app.state.db.connect() as conn:
        return page(
            conn,
            select(
                projects.c.id,
                projects.c.name,
                projects.c.description,
                projects.c.created,
            ).where(projects.c.user_id == user),
            projects.c.created,
            projects.c.id,
            cursor,
            limit,
        )


@router.post("", status_code=201, response_model=out.ProjectView)
async def new_project(data: Project, req: Request, user: User):
    with write(req.app.state.db) as conn:
        check_capacity(conn, projects, projects.c.user_id, user, 50)
        row = dict(id=uid(), user_id=user, created=time.time(), **data.model_dump())
        conn.execute(projects.insert().values(**row))
        return public_project(row)


@router.get("/{p}", response_model=out.ProjectView)
async def get_project(p: str, req: Request, user: User):
    with req.app.state.db.connect() as conn:
        return public_project(owned(conn, p, user))


@router.patch("/{p}", response_model=out.ProjectView)
async def edit_project(p: str, data: Project, req: Request, user: User):
    with write(req.app.state.db) as conn:
        owned(conn, p, user)
        conn.execute(
            projects.update().where(projects.c.id == p).values(**data.model_dump())
        )
        return public_project(owned(conn, p, user))


@router.delete("/{p}", status_code=204)
async def delete_project(p: str, req: Request, user: User):
    with write(req.app.state.db) as conn:
        owned(conn, p, user)
        conn.execute(projects.delete().where(projects.c.id == p))


def show_endpoint(state, row):
    sealed = state.keys.open(row["destination"])
    return {
        **{k: v for k, v in row.items() if k not in {"destination", "claim", "lease"}},
        "url": sealed["url"],
        "has_headers": bool(sealed["headers"]),
    }


@router.get("/{p}/endpoints", response_model=out.Page[out.EndpointView])
async def list_endpoints(
    p: str, req: Request, user: User, limit: Limit = 50, cursor: Cursor = None
):
    with req.app.state.db.connect() as conn:
        owned(conn, p, user)
        data = page(
            conn,
            select(endpoints).where(endpoints.c.project_id == p),
            endpoints.c.created,
            endpoints.c.id,
            cursor,
            limit,
        )
    data["items"] = [show_endpoint(req.app.state, r) for r in data["items"]]
    return data


def settings(state, data, previous=None):
    fields = data.model_dump(exclude={"url", "headers", "preserve_headers"})
    headers = data.headers
    if data.preserve_headers and previous and not headers:
        headers = state.keys.open(previous["destination"])["headers"]
        if headers and (urlsplit(data.url).scheme, urlsplit(data.url).netloc) != (
            urlsplit(state.keys.open(previous["destination"])["url"]).scheme,
            urlsplit(state.keys.open(previous["destination"])["url"]).netloc,
        ):
            raise HTTPException(422, "Re-enter credentials for the new origin.")
    return dict(
        **fields, destination=state.keys.seal({"url": data.url, "headers": headers})
    )


@router.post("/{p}/endpoints", status_code=201, response_model=out.EndpointView)
async def new_endpoint(p: str, data: Endpoint, req: Request, user: User):
    with write(req.app.state.db) as conn:
        owned(conn, p, user)
        check_capacity(conn, endpoints, endpoints.c.project_id, p, 100)
        row = dict(
            id=uid(),
            project_id=p,
            created=time.time(),
            due=time.time(),
            health="unknown",
            streak=0,
            **settings(req.app.state, data),
        )
        conn.execute(endpoints.insert().values(**row))
        return show_endpoint(req.app.state, row)


@router.get("/{p}/endpoints/{e}", response_model=out.EndpointView)
async def get_endpoint(p: str, e: str, req: Request, user: User):
    with req.app.state.db.connect() as conn:
        owned(conn, p, user)
        return show_endpoint(req.app.state, endpoint(conn, p, e))


@router.put("/{p}/endpoints/{e}", response_model=out.EndpointView)
async def edit_endpoint(p: str, e: str, data: Endpoint, req: Request, user: User):
    with write(req.app.state.db) as conn:
        owned(conn, p, user)
        previous = endpoint(conn, p, e)
        if previous["claim"] and previous["lease"] > time.time():
            raise HTTPException(409, "A check is running. Retry after it finishes.")
        conn.execute(
            endpoints.update()
            .where(endpoints.c.id == e)
            .values(
                **settings(req.app.state, data, previous),
                claim=None,
                lease=None,
                due=time.time(),
                streak=0,
            )
        )
        return show_endpoint(req.app.state, endpoint(conn, p, e))


@router.delete("/{p}/endpoints/{e}", status_code=204)
async def delete_endpoint(p: str, e: str, req: Request, user: User):
    with write(req.app.state.db) as conn:
        owned(conn, p, user)
        endpoint(conn, p, e)
        conn.execute(endpoints.delete().where(endpoints.c.id == e))


@router.post("/{p}/endpoints/{e}/check", response_model=out.CheckReceipt)
async def check_endpoint(p: str, e: str, req: Request, user: User):
    state = req.app.state
    with state.db.connect() as conn:
        owned(conn, p, user)
        endpoint(conn, p, e)
    state.limits.check(("run", user), 30, 60)
    if state.slots.locked():
        raise HTTPException(429, "All request slots are busy.")
    async with state.slots:
        job = claim(state, e)
        if not job:
            raise HTTPException(409, "Endpoint is paused or a check is running.")
        result_id = await run_check(state, job)
        if result_id is None:
            raise HTTPException(409, "The endpoint changed before the check completed.")
        return {"result_id": result_id}


@router.post("/{p}/playground/execute", response_model=out.ResponsePreview)
async def playground(p: str, data: Execution, req: Request, user: User):
    state = req.app.state
    with state.db.connect() as conn:
        owned(conn, p, user)
    state.limits.check(("run", user), 30, 60)
    if state.slots.locked():
        raise HTTPException(429, "All request slots are busy.")
    async with state.slots:
        result = await state.execute(data)
    diagnostic = diagnose(result)
    with write(state.db) as conn:
        owned(conn, p, user)
        row = {
            "id": uid(),
            "project_id": p,
            "method": data.method,
            "host": urlsplit(data.url).hostname,
            "status": result.status,
            "created": time.time(),
            "latency": result.latency,
            "size": result.size,
        }
        conn.execute(history.insert().values(**row))
        store_report(conn, diagnostic, history_id=row["id"])
    return {
        **row,
        "headers": result.headers,
        "body": result.body,
        "diagnostic": diagnostic,
    }


@router.get("/{p}/history", response_model=out.Page[out.HistoryEntry])
async def list_history(
    p: str, req: Request, user: User, limit: Limit = 50, cursor: Cursor = None
):
    with req.app.state.db.connect() as conn:
        owned(conn, p, user)
        query = (
            select(history, reports.c.id.label("report_id"))
            .select_from(history.outerjoin(reports))
            .where(history.c.project_id == p)
        )
        return page(conn, query, history.c.created, history.c.id, cursor, limit)


@router.get("/{p}/endpoints/{e}/results", response_model=out.Page[out.MonitorResult])
async def list_results(
    p: str, e: str, req: Request, user: User, limit: Limit = 50, cursor: Cursor = None
):
    with req.app.state.db.connect() as conn:
        owned(conn, p, user)
        endpoint(conn, p, e)
        query = (
            select(results, reports.c.id.label("report_id"))
            .select_from(results.outerjoin(reports))
            .where(results.c.endpoint_id == e)
        )
        return page(conn, query, results.c.created, results.c.id, cursor, limit)


@router.get("/{p}/diagnostics/{d}", response_model=out.Finding)
async def diagnostic(p: str, d: str, req: Request, user: User):
    with req.app.state.db.connect() as conn:
        owned(conn, p, user)
        query = (
            select(reports.c.payload)
            .select_from(
                reports.outerjoin(history)
                .outerjoin(results, reports.c.result_id == results.c.id)
                .outerjoin(endpoints, results.c.endpoint_id == endpoints.c.id)
            )
            .where(
                reports.c.id == d,
                or_(history.c.project_id == p, endpoints.c.project_id == p),
            )
        )
        payload = conn.scalar(query)
        if not payload:
            raise HTTPException(404, "Report not found.")
        return json.loads(payload)


@router.get("/{p}/incidents", response_model=out.Page[out.IncidentView])
async def list_incidents(
    p: str,
    req: Request,
    user: User,
    limit: Limit = 50,
    cursor: Cursor = None,
    status: Literal["all", "open", "resolved"] = "all",
):
    with req.app.state.db.connect() as conn:
        owned(conn, p, user)
        query = (
            select(incidents, endpoints.c.name.label("endpoint"))
            .select_from(incidents.join(endpoints))
            .where(endpoints.c.project_id == p)
        )
        if status != "all":
            query = query.where(
                incidents.c.resolved.is_(None)
                if status == "open"
                else incidents.c.resolved.is_not(None)
            )
        return page(conn, query, incidents.c.opened, incidents.c.id, cursor, limit)


@router.get("/{p}/incidents/{i}", response_model=out.IncidentDetail)
async def incident(p: str, i: str, req: Request, user: User):
    with req.app.state.db.connect() as conn:
        owned(conn, p, user)
        row = (
            conn.execute(
                select(incidents, endpoints.c.name.label("endpoint"))
                .select_from(incidents.join(endpoints))
                .where(endpoints.c.project_id == p, incidents.c.id == i)
            )
            .mappings()
            .first()
        )
        if row is None:
            raise HTTPException(404, "Incident not found.")
        timeline = (
            conn.execute(
                select(events)
                .where(events.c.incident_id == i)
                .order_by(events.c.created)
            )
            .mappings()
            .all()
        )
        return {
            **row,
            "duration": (row["resolved"] or time.time()) - row["opened"],
            "events": [dict(ev) for ev in timeline],
        }


@router.get("/{p}/analytics", response_model=out.Analytics)
async def analytics(
    p: str,
    req: Request,
    user: User,
    start: float | None = None,
    end: float | None = None,
):
    end = time.time() if end is None else end
    start = end - 86400 if start is None else start
    if not 0 <= start < end <= 253402300799 or end - start > 366 * 86400:
        raise HTTPException(422, "Choose a time range of up to 366 days.")
    with req.app.state.db.connect() as conn:
        owned(conn, p, user)
        return summarize(conn, p, start, end)
