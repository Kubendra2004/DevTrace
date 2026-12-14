import os
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

from alembic.config import Config
from sqlalchemy import URL, create_engine, event
from sqlalchemy.pool import NullPool

from alembic import command

BASE = Path(__file__).resolve().parents[2]


def uid():
    return str(uuid4())


def data_directory():
    folder = Path(os.environ.get("DEVTRACE_DATA_DIR", BASE / ".devtrace"))
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    return folder


def make_engine(folder):
    engine = create_engine(
        URL.create("sqlite", database=str(folder / "workspace.sqlite3")),
        poolclass=NullPool,
        hide_parameters=True,
        connect_args={"timeout": 5},
    )

    @event.listens_for(engine, "connect")
    def configure(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA busy_timeout=5000")

    return engine


def migrate(engine):
    config = Config(str(BASE / "alembic.ini"))
    with engine.connect() as conn:
        conn.exec_driver_sql("PRAGMA journal_mode=WAL")
        conn.commit()
        conn.exec_driver_sql("BEGIN IMMEDIATE")
        config.attributes["connection"] = conn
        command.upgrade(config, "head")
        conn.commit()


@contextmanager
def write(engine):
    with engine.connect() as conn:
        conn.exec_driver_sql("BEGIN IMMEDIATE")
        yield conn
        conn.commit()
