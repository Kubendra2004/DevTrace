"""Single bounded network boundary for the playground and scheduler."""

import asyncio
import ipaddress
import json
import re
import socket
import ssl
import time
from dataclasses import dataclass, field
from urllib.parse import urlsplit

import httpx

MAX_RESPONSE = 256 * 1024
SAFE_RESPONSE_HEADERS = {
    "content-type",
    "content-length",
    "date",
    "cache-control",
    "etag",
    "retry-after",
    "last-modified",
}
FORBIDDEN_HEADERS = {
    "host",
    "connection",
    "keep-alive",
    "upgrade",
    "transfer-encoding",
    "content-length",
    "accept-encoding",
    "te",
    "trailer",
    "expect",
    "forwarded",
    "via",
    "x-real-ip",
    "x-original-url",
    "x-rewrite-url",
}


class DestinationError(ValueError):
    pass


def public_ip(value):
    ip = ipaddress.ip_address(value)
    if (
        not ip.is_global
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_loopback
        or ip.is_link_local
        or str(ip) == "168.63.129.16"
    ):
        return False
    if ip.version == 6:
        return (
            ip in ipaddress.ip_network("2000::/3")
            and not ip.sixtofour
            and not ip.teredo
            and ip not in ipaddress.ip_network("2001::/23")
        )
    return True


def parse_url(value):
    if any(ord(c) < 33 or ord(c) == 127 for c in value) or "\\" in value:
        raise DestinationError("Use a valid public HTTP(S) URL.")
    try:
        parsed = urlsplit(value)
        url = httpx.URL(value)
        host = url.raw_host.decode("ascii")
        port = parsed.port
    except (ValueError, UnicodeError, httpx.InvalidURL):
        raise DestinationError("Invalid destination URL.") from None
    if (
        url.scheme not in {"http", "https"}
        or not host
        or parsed.username is not None
        or parsed.password is not None
        or "#" in value
        or "%" in parsed.netloc
        or port not in {None, 80, 443}
        or url.port not in {None, 80, 443}
    ):
        raise DestinationError(
            "Use public HTTP(S) on port 80 or 443 without user info or fragments."
        )
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        if "." not in host or host.rstrip(".").lower().endswith(
            (".localhost", ".local", ".internal", ".home.arpa")
        ):
            raise DestinationError("Destination must be public.")
    else:
        if not public_ip(str(address)):
            raise DestinationError("Destination must be public.")
    return url


def validate_headers(headers):
    for name, value in headers.items():
        if (
            not re.fullmatch(r"[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}", name)
            or name.lower() in FORBIDDEN_HEADERS
            or name.lower().startswith(("proxy-", "x-forwarded-"))
            or not re.fullmatch(r"[ -~]{0,4096}", value)
        ):
            raise DestinationError("Invalid or restricted request header.")


@dataclass
class Observation:
    status: int | None = None
    latency: float = 0
    size: int = 0
    error: str | None = None
    body: str = ""
    headers: dict = field(default_factory=dict)


async def resolve(host, port):
    rows = await asyncio.get_running_loop().getaddrinfo(
        host, port, type=socket.SOCK_STREAM
    )
    addresses = [row[4][0] for row in rows]
    if not addresses or not all(public_ip(a) for a in addresses):
        raise DestinationError("Destination must be public.")
    return addresses[0]


async def execute(spec):
    started = time.perf_counter()
    result = Observation()
    try:
        async with asyncio.timeout(spec.timeout):
            url = parse_url(spec.url)
            host = url.raw_host.decode("ascii")
            address = await resolve(
                host, url.port or (443 if url.scheme == "https" else 80)
            )
            if spec.query:
                url = url.copy_with(
                    query=str(
                        httpx.QueryParams(list(url.params.multi_items()) + spec.query)
                    ).encode()
                )
            headers = httpx.Headers(spec.headers)
            if spec.bearer:
                validate_headers({"Authorization": "Bearer " + spec.bearer})
                headers["Authorization"] = "Bearer " + spec.bearer
            headers["Host"] = url.netloc.decode()
            headers["Accept-Encoding"] = "identity"
            if spec.body and spec.body_type == "json":
                json.loads(spec.body)
                headers.setdefault("Content-Type", "application/json")
            async with (
                httpx.AsyncClient(
                    trust_env=False, follow_redirects=False, timeout=spec.timeout
                ) as client,
                client.stream(
                    spec.method,
                    url.copy_with(host=address),
                    headers=headers,
                    content=spec.body.encode() or None,
                    extensions={"sni_hostname": host},
                ) as response,
            ):
                result.status = response.status_code
                result.headers = {
                    k: v[:512]
                    for k, v in response.headers.items()
                    if k in SAFE_RESPONSE_HEADERS
                }
                if (
                    response.headers.get("content-encoding", "identity").lower()
                    != "identity"
                ):
                    result.error = "encoding"
                else:
                    body = bytearray()
                    async for chunk in response.aiter_raw(chunk_size=8192):
                        if len(body) + len(chunk) > MAX_RESPONSE:
                            result.error = "size"
                            break
                        body.extend(chunk)
                    result.size = len(body)
                    if not result.error:
                        result.body = body.decode("utf-8", errors="replace")
    except (TimeoutError, httpx.TimeoutException):
        result.error = "timeout"
    except socket.gaierror:
        result.error = "dns"
    except (ValueError, RecursionError, httpx.InvalidURL):
        result.error = "invalid"
    except httpx.RequestError as error:
        cause = error
        while cause and not isinstance(cause, ssl.SSLError):
            cause = cause.__cause__
        result.error = "tls" if cause else "connection"
    result.latency = round((time.perf_counter() - started) * 1000, 2)
    return result
