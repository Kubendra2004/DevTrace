"""Optional one-time seed of a default local account for development.

Only runs when both DEVTRACE_SEED_EMAIL and DEVTRACE_SEED_PASSWORD are set.
Never commit real credentials to version control.
"""

import os
import time

from sqlalchemy import select

from app.core.database import uid
from app.models.v1 import users


def seed(conn):
    email = os.environ.get("DEVTRACE_SEED_EMAIL")
    password = os.environ.get("DEVTRACE_SEED_PASSWORD")
    if not email or not password:
        return
    existing = conn.scalar(
        select(users.c.id).where(users.c.email == email.casefold()).limit(1)
    )
    if existing:
        return
    from argon2 import PasswordHasher

    hasher = PasswordHasher(time_cost=2, memory_cost=19456, parallelism=1)
    hashed = hasher.hash(password)
    conn.execute(
        users.insert().values(
            id=uid(),
            email=email.casefold(),
            password=hashed,
            created=time.time(),
        )
    )
