import asyncio
import json
import logging
import os
import time
from contextlib import asynccontextmanager, suppress
from typing import Literal
from urllib.parse import urlsplit

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.api import auth, workspace
from app.core.database import data_directory, make_engine, migrate, uid
from app.core.security import Limits, Secrets
from app.core.seed import seed
from app.services.outbound import execute
from app.workers.monitor import scheduler


def create_app(folder=None, executor=execute, schedule=True):
    @asynccontextmanager
    async def lifespan(application):
        # Emit route templates below so access logs cannot include query credentials.
        logging.getLogger("uvicorn.access").disabled = True
        logging.getLogger("httpx").setLevel(logging.WARNING)
        logging.getLogger("httpcore").setLevel(logging.WARNING)
        state = application.state
        directory = folder or data_directory()
        directory.mkdir(parents=True, exist_ok=True)
        state.keys = Secrets(directory)
        state.db = make_engine(directory)
        migrate(state.db)
        with state.db.connect() as conn:
            conn.exec_driver_sql("BEGIN IMMEDIATE")
            seed(conn)
            conn.commit()
        state.execute = executor
        state.limits = Limits()
        state.hash_slots = asyncio.Semaphore(2)
        state.slots = asyncio.Semaphore(3)
        state.retention = max(
            1, min(365, int(os.getenv("DEVTRACE_RETENTION_DAYS", "30")))
        )
        state.secure_cookie = os.getenv("DEVTRACE_SECURE_COOKIE") == "1"
        task = asyncio.create_task(scheduler(state)) if schedule else None
        try:
            yield
        finally:
            if task:
                task.cancel()
                with suppress(asyncio.CancelledError):
                    await task
            state.db.dispose()

    application = FastAPI(title="DevTrace", version="1.0.0", lifespan=lifespan)
    application.include_router(auth.router)
    application.include_router(workspace.router)
    application.add_api_route(
        "/health/live", liveness, response_model=Health, tags=["health"]
    )
    origins = {
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:8000",
        "http://localhost:8000",
    }
    if origin := os.getenv("DEVTRACE_ORIGIN"):
        origins.add(origin)

    @application.middleware("http")
    async def guard(request, call_next):
        started = time.perf_counter()
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            if (
                request.headers.get("origin")
                and request.headers["origin"] not in origins
            ):
                return JSONResponse({"detail": "Origin is not allowed."}, 403)
            if request.headers.get("sec-fetch-site") == "cross-site":
                return JSONResponse({"detail": "Cross-site writes are blocked."}, 403)
            length = request.headers.get("content-length", "0")
            if (
                "transfer-encoding" in request.headers
                or not length.isdecimal()
                or len(length) > 8
                or int(length) > 131072
            ):
                return JSONResponse(
                    {"detail": "Request exceeds the local input limit."}, 413
                )
        response = await call_next(request)
        request_id = uid()
        response.headers["X-Request-ID"] = request_id
        logging.getLogger("uvicorn.error").info(
            json.dumps(
                {
                    "event": "http_request",
                    "request_id": request_id,
                    "method": request.method,
                    "route": getattr(request.scope.get("route"), "path", "unmatched"),
                    "status": response.status_code,
                    "elapsed_ms": round((time.perf_counter() - started) * 1000, 1),
                }
            )
        )
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    @application.exception_handler(RequestValidationError)
    async def validation_error(request, error):
        messages = [
            f"{'.'.join(map(str, detail['loc'][1:]))} — {detail['msg']}"
            for detail in error.errors()[:4]
        ]
        return JSONResponse({"detail": "; ".join(messages)}, 422)

    application.add_middleware(
        TrustedHostMiddleware,
        allowed_hosts=list({urlsplit(o).hostname for o in origins}),
    )
    return application


class Health(BaseModel):
    status: Literal["ok"]


def liveness() -> Health:
    """Report that the API process can serve requests."""
    return Health(status="ok")


app = create_app()
