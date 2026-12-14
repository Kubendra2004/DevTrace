import asyncio
import time
from typing import Annotated

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.core.database import uid, write
from app.core.security import digest, new_refresh
from app.models.v1 import sessions, users
from app.schemas import outputs as out
from app.schemas.inputs import Credentials

router = APIRouter(prefix="/api/v1/auth", tags=["Sessions"])
hasher = PasswordHasher(time_cost=2, memory_cost=19456, parallelism=1)
DUMMY = hasher.hash("DevTrace dummy verification")
ACCESS_TTL = 600
COOKIE = "devtrace_refresh"
COOKIE_PATH = "/api/v1/auth"
bearer = HTTPBearer(auto_error=False)


def reject():
    return HTTPException(401, "Please sign in again.")


def current(
    request: Request,
    auth: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
):
    if auth is None:
        raise reject()
    try:
        claims = jwt.decode(
            auth.credentials,
            request.app.state.keys.signing,
            algorithms=["HS256"],
            issuer="devtrace",
            options={"require": ["exp", "sub", "sid", "iss"]},
        )
    except jwt.InvalidTokenError:
        raise reject() from None
    with request.app.state.db.connect() as conn:
        valid = conn.scalar(
            select(sessions.c.id)
            .where(
                sessions.c.family == claims["sid"],
                sessions.c.user_id == claims["sub"],
                sessions.c.revoked.is_(False),
                sessions.c.used.is_(False),
                sessions.c.expires > time.time(),
            )
            .limit(1)
        )
    if not valid:
        raise reject()
    return claims["sub"]


def issue(request, response, conn, user, family=None):
    raw = new_refresh()
    now = int(time.time())
    family = family or uid()
    conn.execute(
        sessions.insert().values(
            id=uid(),
            user_id=user["id"],
            digest=digest(raw),
            family=family,
            expires=now + 7 * 86400,
            used=False,
            revoked=False,
        )
    )
    response.set_cookie(
        COOKIE,
        raw,
        max_age=7 * 86400,
        httponly=True,
        secure=request.app.state.secure_cookie,
        samesite="strict",
        path=COOKIE_PATH,
    )
    access = jwt.encode(
        {"sub": user["id"], "sid": family, "iss": "devtrace", "exp": now + ACCESS_TTL},
        request.app.state.keys.signing,
        algorithm="HS256",
    )
    return {"access_token": access, "email": user["email"], "expires_in": ACCESS_TTL}


def auth_limit(request):
    host = request.client.host if request.client else "local"
    request.app.state.limits.check(("auth", host), 20, 60)


@router.post("/register", status_code=201, response_model=out.Session)
async def register(data: Credentials, request: Request, response: Response):
    auth_limit(request)
    if len(data.password) < 12:
        raise HTTPException(422, "Use a password with at least 12 characters.")
    async with request.app.state.hash_slots:
        hashed = await asyncio.to_thread(hasher.hash, data.password)
    user = {"id": uid(), "email": str(data.email).casefold()}
    try:
        with write(request.app.state.db) as conn:
            conn.execute(
                users.insert().values(**user, password=hashed, created=time.time())
            )
            return issue(request, response, conn, user)
    except IntegrityError:
        raise HTTPException(409, "This email is already registered.") from None


@router.post("/login", response_model=out.Session)
async def login(data: Credentials, request: Request, response: Response):
    auth_limit(request)
    with request.app.state.db.connect() as conn:
        user = (
            conn.execute(
                select(users).where(users.c.email == str(data.email).casefold())
            )
            .mappings()
            .first()
        )
    async with request.app.state.hash_slots:
        try:
            await asyncio.to_thread(
                hasher.verify, user["password"] if user else DUMMY, data.password
            )
        except VerifyMismatchError:
            raise HTTPException(401, "Email or password is incorrect.") from None
    if user is None:
        raise reject()
    with write(request.app.state.db) as conn:
        return issue(request, response, conn, user)


@router.post("/refresh", response_model=out.Session)
async def refresh(request: Request, response: Response):
    token = request.cookies.get(COOKIE, "")
    with write(request.app.state.db) as conn:
        row = (
            conn.execute(select(sessions).where(sessions.c.digest == digest(token)))
            .mappings()
            .first()
        )
        if row and row["used"]:
            conn.execute(
                sessions.update()
                .where(sessions.c.family == row["family"])
                .values(revoked=True)
            )
        elif row and not row["revoked"] and row["expires"] > time.time():
            conn.execute(
                sessions.update().where(sessions.c.id == row["id"]).values(used=True)
            )
            user = (
                conn.execute(
                    select(users.c.id, users.c.email).where(
                        users.c.id == row["user_id"]
                    )
                )
                .mappings()
                .one()
            )
            return issue(request, response, conn, user, row["family"])
    raise reject()


@router.post("/logout", status_code=204)
async def logout(request: Request, response: Response):
    with write(request.app.state.db) as conn:
        family = conn.scalar(
            select(sessions.c.family).where(
                sessions.c.digest == digest(request.cookies.get(COOKIE, ""))
            )
        )
        if family:
            conn.execute(
                sessions.update()
                .where(sessions.c.family == family)
                .values(revoked=True)
            )
    response.delete_cookie(COOKIE, path=COOKIE_PATH)
