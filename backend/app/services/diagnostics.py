RULES = {
    400: (
        "Bad request",
        "The request may violate the API schema.",
        "Compare the payload and parameters with the API contract.",
    ),
    401: (
        "Authentication required",
        "Credentials may be missing or expired.",
        "Verify the authentication scheme and credential expiry.",
    ),
    403: (
        "Access forbidden",
        "The credential may lack permission.",
        "Check scopes and the resource access policy.",
    ),
    404: (
        "Resource unavailable",
        "The path or resource identifier may have changed.",
        "Check the route, version and identifier.",
    ),
    408: (
        "Upstream request timeout",
        "The server may have waited too long for the request.",
        "Inspect upstream request timing.",
    ),
    429: (
        "Rate limited",
        "A provider quota may have been reached.",
        "Review Retry-After and reduce the request rate.",
    ),
    500: (
        "Server error",
        "An upstream handler may have failed.",
        "Correlate the check time with application logs.",
    ),
    502: (
        "Bad gateway",
        "A gateway may have received an invalid upstream response.",
        "Inspect gateway logs and upstream health.",
    ),
    503: (
        "Service unavailable",
        "The service may be overloaded or in maintenance.",
        "Check capacity and the provider status page.",
    ),
    504: (
        "Gateway timeout",
        "An upstream dependency may be slow.",
        "Review gateway and dependency timings.",
    ),
    "dns": (
        "DNS resolution failed",
        "The hostname or DNS service may be unavailable.",
        "Verify the hostname and public DNS records.",
    ),
    "tls": (
        "TLS verification failed",
        "The certificate may be expired or mismatched.",
        "Inspect the certificate chain and hostname.",
    ),
    "connection": (
        "Connection failed",
        "The service or network may be unavailable.",
        "Check network reachability and service logs.",
    ),
    "timeout": (
        "Request deadline exceeded",
        "The network or application may be slow.",
        "Inspect latency and the configured timeout.",
    ),
    "invalid": (
        "Request blocked",
        "The destination, headers or request body may violate the request policy.",
        "Check the public URL, headers and body format.",
    ),
    "size": (
        "Response limit reached",
        "The response may be larger than the allowed preview.",
        "Use a paginated or smaller response.",
    ),
    "encoding": (
        "Unsupported content encoding",
        "The server may ignore identity encoding.",
        "Configure an uncompressed response for this endpoint.",
    ),
    "latency": (
        "Latency threshold exceeded",
        "The service or network may be under load.",
        "Compare recent measurements and server timing.",
    ),
    "status": (
        "Unexpected HTTP status",
        "The API contract or route may have changed.",
        "Compare the expected and observed HTTP status.",
    ),
}


def diagnose(result, expected=None, threshold=None):
    failed = (
        result.status != expected
        if expected is not None
        else (result.status or 0) >= 400
    )
    rule = result.error
    if not rule and failed:
        rule = result.status if result.status in RULES else "status"
    if not rule and threshold and result.latency > threshold:
        rule = "latency"
    if not rule:
        return None
    symptom, cause, step = RULES[rule]
    return {
        "symptom": symptom,
        "severity": "warning" if rule == "latency" else "error",
        "evidence": {
            "http_status": result.status,
            "elapsed_ms": result.latency,
            "expected_status": expected,
            "threshold_ms": threshold,
            "transport_error": result.error,
        },
        "possible_causes": [cause],
        "steps": [step],
        "rule_version": 1,
    }
