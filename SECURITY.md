# Security

DevTrace is intended for local development on loopback with one Uvicorn worker. The browser uses a same-origin API proxy. Set an explicit trusted origin, use TLS and set DEVTRACE_SECURE_COOKIE=1 before considering a different deployment. Deployments needing network-level egress filtering must enforce it at the host or network boundary.

## Accounts and stored data

Passwords use Argon2id. Ten-minute JWT access tokens stay in browser memory. The server stores digests of rotating seven-day refresh cookies and checks session-family validity on authenticated requests. Reuse of an already consumed refresh token revokes its family. Browser mutations enforce origin policy and local session cookies use HttpOnly and SameSite Strict. Ownership is checked in the backend before accessing projects or their children.

Monitor URLs and headers are encrypted using Fernet. A dedicated environment-provided key can replace the generated local key. Protect the key and SQLite file with filesystem permissions and keep both out of Git. Deleting the key can make stored destinations unreadable. A person with access to both files can decrypt credentials.

## Outbound policy

The production executor accepts HTTP(S) on ports 80 and 443. It checks literal IPs and all DNS answers, pins a validated IP in the connection URL, and keeps the original hostname for TLS and Host. TLS verification remains enabled. Redirects and environment proxies are disabled. Caller headers cannot override routing or framing. A total timeout, bounded concurrency, request quotas and a 256 KiB response cap restrict resource use. Compressed responses are declined. Only selected response headers are exposed.

Interactive response bodies are shown to the requesting user and discarded. History retains the host, method, time, status, latency and size. Diagnostics contain structured status and timing data. Keep secrets out of project and endpoint display names.

## Reporting

Contact the maintainer privately with the affected revision, observed impact and sanitized reproduction context. Omit credentials, session tokens and customer data. Use private GitHub security reporting if the repository enables it.
