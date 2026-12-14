# DevTrace architecture

## Runtime

The native application runs in two terminals. Vite serves the React client and proxies API traffic to a single FastAPI/Uvicorn process on loopback. Uvicorn's lifespan migrates SQLite, initializes limits and starts one cancellable scheduler. Stopping Uvicorn stops monitoring. No separate broker or database service is involved.

```mermaid
flowchart LR
  Browser --> Vite --> API[FastAPI]
  API --> Auth[Sessions and ownership checks]
  Auth --> DB[(SQLite WAL)]
  API --> HTTP[Public HTTP executor]
  Scheduler --> HTTP
  Scheduler --> DB
  HTTP --> Public[Validated destination]
```

## Data model

The frozen v1 SQLAlchemy Core schema is in backend/app/models/v1.py. Revision 0001_workspace installs it. SQLite connections enforce foreign keys and a five-second busy timeout. Writes that claim work, rotate credentials or transition incidents use BEGIN IMMEDIATE. Network and password-hashing work run outside write transactions. UUID strings identify resources. Times in the API and database are UTC Unix seconds, rendered in the browser's local time.

| Table | Relationship and invariants |
| --- | --- |
| users | Unique normalized email and Argon2id password hash. |
| refresh_tokens | Each belongs to a user. Unique token digest, session family, expiry and consumed/revoked flags. |
| projects | Each belongs to one user. Deletion cascades through project resources. |
| endpoints | Each belongs to one project. Stores encrypted URL and headers, check policy, latest health, consecutive failures, due time and fenced lease. Due active monitors are indexed. |
| monitoring_results | Each belongs to one endpoint. Unique execution slot with timestamp, measured latency, bytes, availability and resulting health. |
| request_history | Each belongs to one project. Records method, destination host, timing, response status and bytes. |
| incidents | Each belongs to an endpoint. A partial unique index allows one unresolved incident per endpoint. |
| incident_events | Open and recovery observations belong to their incident and survive raw evidence retention. |
| diagnostic_reports | Each report attaches exclusively to a result or a playground execution. Includes rule version, symptom, severity, observed facts, possible causes and actions. |

## HTTP contracts

FastAPI serves /health/live and the OpenAPI contract at /openapi.json and /docs. The table lists routes under /api/v1. Authenticated resource routes require a Bearer JWT. Lists use a bounded limit and an opaque cursor over creation time and ID, and return items and next.

| Path | Supported operations |
| --- | --- |
| /auth/register, /auth/login | POST email and password. Success returns a session with access token, expiry and email, and sets the refresh cookie. Registration returns 201. |
| /auth/refresh, /auth/logout | POST to rotate cookie/access token or revoke a family and clear its cookie. Logout returns 204. |
| /projects, /projects/{p} | GET list/detail, POST creation, PATCH name/description, DELETE cascade. Up to 50 projects per user. |
| /projects/{p}/endpoints, /projects/{p}/endpoints/{e} | GET list/detail, POST creation, PUT full configuration, DELETE cascade. Up to 100 monitors per project. Saved headers are masked. Changing credential origin requires re-entry. |
| /projects/{p}/endpoints/{e}/check, /results | POST an immediate check of an active monitor, GET historical checks with optional diagnostic IDs. |
| /projects/{p}/playground/execute, /projects/{p}/history | POST a bounded HTTP execution, GET paginated metadata. The immediate response contains a transient body, selected headers and any diagnostic. |
| /projects/{p}/analytics | GET a time window using start and end UTC Unix seconds. Returns health counts, checks, availability, mean, P95, success/failure rates, open incidents and latency buckets. |
| /projects/{p}/incidents, /projects/{p}/incidents/{i} | GET incident list filtered by status or detail with duration and ordered events. |
| /projects/{p}/diagnostics/{d} | GET structured evidence and troubleshooting suggestions for a scoped execution. |

Inaccessible resources return 404, invalid or expired sessions return 401, validation returns 422, and quotas return 429. A locked or paused endpoint returns 409 on a manual check. Query parameters and user-directed content are excluded from application request logs.

## Scheduling and measurements

The scheduler picks the oldest due active endpoint. A transaction claims the endpoint for its deadline plus a grace period. The executor checks the claim before sending a request. Completion atomically writes the result, advances the schedule, updates state and opens or resolves an incident. A stale completion cannot write a result. Expired leases are reclaimable after restart. There is no replay of all missed checks. Manual checks and scheduled checks share three outbound slots. Interactive requests also share a 30-per-minute user quota.

An expected status with a completed transfer counts as available. Slow successes mark health degraded and preserve availability. Consecutive failed checks mark an endpoint down at its configured threshold and open one incident. A healthy check resolves it. Unchecked monitors have unknown health. Paused monitors retain the last recorded health and display their paused state in the directory.

Analytics filter by project and the half-open interval [start, end). P95 uses continuous interpolation between ordered latency observations. Empty windows return null rates and latencies. The chart aggregates mean latency into up to 40 time buckets with observations. Retention removes bounded batches of expired evidence while preserving incident summaries and timelines.

## Trust boundaries and front end

See SECURITY.md for DNS pinning, TLS, redirect handling, encryption, quotas, cookies and ownership. Only test entry points inject fixture transport. The browser uses React Router for navigation and TanStack Query for scoped caching. It clears resource caches on identity changes, keeps access tokens in memory, serializes refreshes and supports cookie-based reload. Active data views refresh selectively while visible. Theme and project preferences remain in local storage.

## Deployment scope

SQLite, a single scheduler and in-memory limits are designed for one running API process. Multi-worker or multi-host deployments need coordinated leases, shared limits and a separate deployment review. The optional container pair uses the same application and SQLite schema.
