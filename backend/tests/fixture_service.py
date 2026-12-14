"""Deterministic upstream mounted only by the test entry points."""

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.services.outbound import Observation


def fixture_executor():
    upstream = FastAPI()
    counts = {}

    @upstream.api_route(
        "/{path:path}",
        methods=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"],
    )
    async def respond(path: str, request: Request):
        counts[path] = counts.get(path, 0) + 1
        status = 503 if path == "cycle" and counts[path] <= 2 else 200
        return JSONResponse(
            {"method": request.method, "call": counts[path]}, status_code=status
        )

    async def execute(spec):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=upstream)
        ) as client:
            response = await client.request(
                spec.method, spec.url, params=spec.query, content=spec.body
            )
            return Observation(
                response.status_code,
                25.0,
                len(response.content),
                body=response.text,
                headers={"content-type": "application/json"},
            )

    return execute
