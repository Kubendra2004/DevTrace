"""Frozen initial schema shared by migration 0001 and the Core query layer."""

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Float,
    ForeignKey,
    Index,
    Integer,
    MetaData,
    String,
    Table,
    Text,
)

metadata = MetaData()


def pk():
    return Column("id", String(36), primary_key=True)


def ref(name, table):
    return Column(
        name,
        String(36),
        ForeignKey(f"{table}.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )


def stamp(name):
    return Column(name, Float, nullable=False)


users = Table(
    "users",
    metadata,
    pk(),
    Column("email", String(254), nullable=False, unique=True),
    Column("password", Text, nullable=False),
    stamp("created"),
)
sessions = Table(
    "refresh_tokens",
    metadata,
    pk(),
    ref("user_id", "users"),
    Column("digest", String(64), unique=True, nullable=False),
    Column("family", String(36), nullable=False, index=True),
    stamp("expires"),
    Column("used", Boolean, nullable=False),
    Column("revoked", Boolean, nullable=False),
)
projects = Table(
    "projects",
    metadata,
    pk(),
    ref("user_id", "users"),
    Column("name", String(100), nullable=False),
    Column("description", Text, nullable=False),
    stamp("created"),
)
endpoints = Table(
    "endpoints",
    metadata,
    pk(),
    ref("project_id", "projects"),
    Column("name", String(100), nullable=False),
    Column("destination", Text, nullable=False),
    Column("method", String(8), nullable=False),
    Column("expected", Integer, nullable=False),
    Column("interval", Integer, nullable=False),
    Column("timeout", Integer, nullable=False),
    Column("threshold_ms", Integer, nullable=False),
    Column("failures", Integer, nullable=False),
    Column("active", Boolean, nullable=False),
    Column("health", String(16), nullable=False),
    Column("streak", Integer, nullable=False),
    stamp("due"),
    Column("claim", String(36)),
    Column("lease", Float),
    stamp("created"),
    CheckConstraint("interval >= 15 AND timeout >= 1 AND failures >= 1"),
)
Index("ix_endpoint_due", endpoints.c.active, endpoints.c.due)
results = Table(
    "monitoring_results",
    metadata,
    pk(),
    ref("endpoint_id", "endpoints"),
    stamp("created"),
    Column("slot", String(36), unique=True, nullable=False),
    Column("status", Integer),
    Column("latency", Float, nullable=False),
    Column("size", Integer, nullable=False),
    Column("success", Boolean, nullable=False),
    Column("health", String(16), nullable=False),
)
Index("ix_result_time", results.c.endpoint_id, results.c.created)
history = Table(
    "request_history",
    metadata,
    pk(),
    ref("project_id", "projects"),
    stamp("created"),
    Column("method", String(8), nullable=False),
    Column("host", Text, nullable=False),
    Column("status", Integer),
    Column("latency", Float, nullable=False),
    Column("size", Integer, nullable=False),
)
Index("ix_history_time", history.c.project_id, history.c.created)
incidents = Table(
    "incidents",
    metadata,
    pk(),
    ref("endpoint_id", "endpoints"),
    stamp("opened"),
    Column("resolved", Float),
    Column("reason", Text, nullable=False),
)
Index(
    "uq_open_incident",
    incidents.c.endpoint_id,
    unique=True,
    sqlite_where=incidents.c.resolved.is_(None),
)
events = Table(
    "incident_events",
    metadata,
    pk(),
    ref("incident_id", "incidents"),
    stamp("created"),
    Column("message", Text, nullable=False),
)
reports = Table(
    "diagnostic_reports",
    metadata,
    pk(),
    Column(
        "result_id",
        String(36),
        ForeignKey("monitoring_results.id", ondelete="CASCADE"),
        unique=True,
    ),
    Column(
        "history_id",
        String(36),
        ForeignKey("request_history.id", ondelete="CASCADE"),
        unique=True,
    ),
    Column("payload", Text, nullable=False),
    CheckConstraint("(result_id IS NULL) != (history_id IS NULL)"),
)
