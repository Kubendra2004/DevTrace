import base64
import json

from fastapi import HTTPException
from sqlalchemy import and_, or_, select

from app.models.v1 import endpoints, projects


def owned(conn, project, user):
    row = (
        conn.execute(
            select(projects).where(projects.c.id == project, projects.c.user_id == user)
        )
        .mappings()
        .first()
    )
    if row is None:
        raise HTTPException(404, "Project not found.")
    return dict(row)


def endpoint(conn, project, identifier):
    row = (
        conn.execute(
            select(endpoints).where(
                endpoints.c.id == identifier, endpoints.c.project_id == project
            )
        )
        .mappings()
        .first()
    )
    if row is None:
        raise HTTPException(404, "Endpoint not found.")
    return dict(row)


def page(conn, query, stamp, identifier, cursor, limit):
    if cursor:
        try:
            last, key = json.loads(base64.urlsafe_b64decode(cursor))
            query = query.where(
                or_(
                    stamp < float(last),
                    and_(stamp == float(last), identifier < str(key)),
                )
            )
        except (ValueError, TypeError, OverflowError):
            raise HTTPException(422, "Invalid page cursor.") from None
    rows = (
        conn.execute(query.order_by(stamp.desc(), identifier.desc()).limit(limit + 1))
        .mappings()
        .all()
    )
    items = [dict(r) for r in rows[:limit]]
    after = None
    if len(rows) > limit:
        row = rows[limit - 1]
        after = base64.urlsafe_b64encode(
            json.dumps([row[stamp], row[identifier]]).encode()
        ).decode()
    return {"items": items, "next": after}
