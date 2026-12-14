from sqlalchemy import Integer, case, func, select

from app.models.v1 import endpoints, incidents, results


def summarize(conn, p, start, end):
    e = endpoints.c
    r = results.c
    counts = dict(
        conn.execute(
            select(e.health, func.count()).where(e.project_id == p).group_by(e.health)
        ).all()
    )
    base = results.join(endpoints, r.endpoint_id == e.id)
    scope = (e.project_id == p, r.created >= start, r.created < end)

    def query(*cols):
        return select(*cols).select_from(base).where(*scope)

    n, ok, avg = conn.execute(
        query(
            func.count(), func.sum(case((r.success, 1), else_=0)), func.avg(r.latency)
        )
    ).one()
    rate = round(100 * ok / n, 2) if n else None
    p95 = None
    if n:
        index = (n - 1) * 0.95
        pair = conn.scalars(
            query(r.latency).order_by(r.latency).offset(int(index)).limit(2)
        ).all()
        p95 = round(pair[0] + (pair[-1] - pair[0]) * (index - int(index)), 2)
    width = max(1, (end - start) / 40)
    bucket = ((r.created - start) / width).cast(Integer)
    series = [
        {"time": start + k * width, "latency": round(value, 2), "checks": count}
        for k, value, count in conn.execute(
            query(bucket, func.avg(r.latency), func.count())
            .group_by(bucket)
            .order_by(bucket)
        )
    ]
    active = conn.scalar(
        select(func.count())
        .select_from(incidents.join(endpoints))
        .where(e.project_id == p, incidents.c.resolved.is_(None))
    )
    return {
        "total": sum(counts.values()),
        "health": {
            k: counts.get(k, 0) for k in ("operational", "degraded", "down", "unknown")
        },
        "checks": n,
        "uptime": rate,
        "success_rate": rate,
        "failure_rate": round(100 - rate, 2) if n else None,
        "average": round(avg, 2) if n else None,
        "p95": p95,
        "active_incidents": active,
        "series": series,
    }
