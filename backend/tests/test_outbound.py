import asyncio
import socket
import ssl

import httpx
import pytest

from app.schemas.inputs import Execution
from app.services import outbound
from app.services.diagnostics import RULES, diagnose
from app.services.outbound import Observation


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1",
        "http://[::1]",
        "http://169.254.169.254",
        "ftp://example.com",
        "http://user@public.example",
        "http://public.example:1234",
        "http://[ff02::1]",
        "http://[::ffff:7f00:1]",
        "http://168.63.129.16",
    ],
)
def test_destination_rejections(url):
    with pytest.raises(ValueError):
        Execution(url=url)


@pytest.mark.parametrize(
    "name", ["Host", "Content-Length", "X-Forwarded-Host", "Proxy-Authorization"]
)
def test_header_policy(name):
    with pytest.raises(ValueError):
        Execution(url="https://fixture.example", headers={name: "forbidden"})


@pytest.mark.anyio
async def test_mixed_dns_answers_blocked(monkeypatch):
    async def mixed(*args, **kwargs):
        return [
            (0, 0, 0, "", ("93.184.216.34", 443)),
            (0, 0, 0, "", ("127.0.0.1", 443)),
        ]

    monkeypatch.setattr(asyncio.get_running_loop(), "getaddrinfo", mixed)
    with pytest.raises(ValueError):
        await outbound.resolve("fixture.example", 443)


@pytest.mark.anyio
@pytest.mark.parametrize(
    "case",
    ["redirect", "size", "timeout", "tls", "dns", "encoding", "connection", "success"],
)
async def test_pinned_transport_and_limits(monkeypatch, case):
    calls = []

    async def resolver(host, port):
        assert host == "fixture.example"
        if case == "dns":
            raise socket.gaierror()
        return "93.184.216.34"

    class Stream(httpx.AsyncByteStream):
        async def __aiter__(self):
            yield b"x" * (outbound.MAX_RESPONSE + 1 if case == "size" else 1)

    async def handler(request):
        calls.append(request)
        assert str(request.url.host) == "93.184.216.34"
        assert request.headers["host"] == "fixture.example"
        assert request.extensions["sni_hostname"] == "fixture.example"
        if case == "timeout":
            raise httpx.ReadTimeout("fixture")
        if case == "tls":
            raise httpx.ConnectError("fixture") from ssl.SSLCertVerificationError()
        if case == "connection":
            raise httpx.ConnectError("fixture")
        headers = {"Set-Cookie": "private", "Location": "http://127.0.0.1"}
        if case == "encoding":
            headers["content-encoding"] = "gzip"
        return httpx.Response(
            302 if case == "redirect" else 200, headers=headers, stream=Stream()
        )

    original = httpx.AsyncClient

    def client(**opts):
        assert opts["trust_env"] is False and opts["follow_redirects"] is False
        return original(transport=httpx.MockTransport(handler), **opts)

    monkeypatch.setattr(outbound, "resolve", resolver)
    monkeypatch.setattr(httpx, "AsyncClient", client)
    result = await outbound.execute(
        Execution(url="https://fixture.example/check", query=[("p", "1")])
    )
    assert len(calls) == (0 if case == "dns" else 1)
    assert result.error == (None if case in {"redirect", "success"} else case)
    assert "set-cookie" not in result.headers
    if case == "redirect":
        assert result.status == 302


@pytest.mark.parametrize("rule", list(RULES))
def test_diagnostic_rules(rule):
    result = Observation(
        status=rule if isinstance(rule, int) else 201 if rule == "status" else 200,
        latency=2000 if rule == "latency" else 20,
        error=rule
        if isinstance(rule, str) and rule not in {"latency", "status"}
        else None,
    )
    report = diagnose(result, 200, 1000)
    assert (
        report["symptom"] == RULES[rule][0] and report["evidence"] and report["steps"]
    )
