# DevTrace development log

## v1.0 progress

**1 of 9 phases complete (11% by phase count).**

| Phase | Status |
| --- | --- |
| 1. Repository and architecture | Complete |
| 2. Authentication and database | Upcoming |
| 3. API playground | Upcoming |
| 4. Automated monitoring | Upcoming |
| 5. Incidents and diagnostics | Upcoming |
| 6. Frontend integration | Upcoming |
| 7. Testing and security audit | Upcoming |
| 8. Documentation and release | Upcoming |
| 9. GitHub submission | Upcoming, requires authorization |

## 2026-12-14 · Native startup for low-memory machines

The default local workflow now uses one Uvicorn worker and Vite. The React/TypeScript frontend checks real liveness on load or on request. Docker, PostgreSQL, Redis and Celery are optional for this workflow. Planned persistence uses SQLite and planned monitoring uses a bounded scheduler in the API process.

- Added frontend/package.json, package-lock.json, tsconfig.json, vite.config.ts, index.html, src/main.tsx and src/style.css. Exported runtime dependencies to backend/requirements.txt for pip installs.
- Updated README.md, AGENTS.md, ARCHITECTURE.md, IMPLEMENTATION_PLAN.md, SECURITY.md and the CI workflow to cover native development. Configured the supplied GitHub URL as the local origin. Publication awaits the maintainer's instruction after testing.
- Ran the backend suite (2 passed), Ruff lint and format checks (passed) and npm run build (TypeScript and Vite passed).
- Ran npm run dev and Python's Uvicorn module from their documented directories. Headless Edge rendered Unavailable with the backend stopped and Connected with it running. Direct and proxied health returned the expected payload. Proxied API docs and OpenAPI served successfully.
- The tests cover startup and connectivity. Peak RAM on the maintainer's machine has not been measured.

## 2026-12-14 · Seed default account

Added optional one-time seed of a default local account via `DEVTRACE_SEED_EMAIL` and `DEVTRACE_SEED_PASSWORD`. The seed runs inside the API lifespan after migration and is a no-op unless both vars are set, and a no-op if the email already exists. Documented in README.md and `.env.example`.

| Check | Observed result |
| --- | --- |
| ruff check / ruff format --check | Passed. |
| pytest | 50 passed. |
| Login with seeded account | HTTP 200, access token + refresh cookie returned. |

Seeded account (development only):
- Email: dev@example.com
- Password: DevTraceLocal!2026

## 2026-12-14 · Phase 1 verification

Ruff import sorting fixed in app/api/auth.py, app/api/workspace.py and app/schemas/outputs.py reformatted. Full verification re-run:

| Check | Observed result |
| --- | --- |
| uv lock --check --offline | Passed for Python 3.12, 25 packages resolved. |
| python -B -m pytest -q -p no:cacheprovider | 50 passed. Tests cover auth, projects, endpoints, playground, outbound SSRF, monitoring, incidents, diagnostics, analytics, restart recovery and replay protection. |
| ruff check --no-cache . | Passed. |
| ruff format --check --no-cache . | Passed for all 22 Python files. |
| npm test | 3 passed. |
| npm run format:check | All files formatted. |
| npx tsc --noEmit | Passed. |
| npm run build | Production build succeeded. |

Docker and psql were unavailable on PATH. Container image builds, Compose startup and service health remain unverified locally. The GitHub Actions workflow includes these container checks.

## 2026-12-14 · Phase 1

Initialized a local Git repository on main in an empty workspace. The VS Code launch command exited successfully. Codex assisted with the monorepo layout, design, implementation plan and executable API foundation.

### Decisions

- A small FastAPI liveness route allows the documented local entry point to be exercised before the schema and sessions exist. Swagger UI and the generated contract are accessible immediately.
- PostgreSQL owns durable application records. Redis is reserved for coordination and task delivery. Phase 1 keeps both data containers on an internal network. Later work connects only the services that require data access.
- The architecture specifies a common outbound HTTP transport, ownership-scoped queries, single-use refresh tokens and atomic incident transitions. Their implementation and verification are assigned to the relevant phase.
- Directory markers preserve the planned layout in a fresh checkout. The frontend toolchain image and CI definition are ready for container verification.

### Created files

| Area | Paths |
| --- | --- |
| Repository | README.md, AGENTS.md, ARCHITECTURE.md, IMPLEMENTATION_PLAN.md, DEVELOPMENT_LOG.md, SECURITY.md, CONTRIBUTING.md, LICENSE, .gitignore, .env.example |
| Infrastructure | docker-compose.yml, .github/workflows/ci.yml, backend/Dockerfile, frontend/Dockerfile, backend/.dockerignore, frontend/.dockerignore |
| Backend | backend/pyproject.toml, backend/uv.lock, backend/app/__init__.py, backend/app/main.py, backend/tests/test_health.py |
| Directory markers | backend/app/{api,core,models,schemas,repositories,services,workers}/.gitkeep, backend/alembic/versions/.gitkeep, frontend/src/{components,features,pages,hooks,services,types}/.gitkeep |

### Local verification

Windows PowerShell with Git 2.49.0, Python 3.12.9, Node 22.12.0 and npm 11.2.0. Installed uv 0.13.15 in an ignored local environment and synced the backend environment from public PyPI.

| Check | Observed result |
| --- | --- |
| uv lock --check --offline | Passed for Python 3.12, 25 packages resolved. |
| python -B -m pytest -q -p no:cacheprovider | 2 passed. Tests exercise liveness and the OpenAPI contract using HTTPX's ASGI transport. |
| ruff check --no-cache . | Passed. |
| ruff format --check --no-cache . | Passed for all 3 Python files. |
| Uvicorn loopback smoke test | Started a temporary API process. /health/live returned HTTP 200 with the expected payload and /docs returned HTTP 200. Stopped the process after verification. |
| YAML and network configuration | Parsed Compose and CI YAML locally. Checked service names, internal data network, absence of database/broker port publications, loopback API binding and CI job presence. |
| Git ignore rules | Confirmed .env and both virtual environments are ignored. |

Docker and psql were unavailable on PATH. Container image builds, Compose startup and service health remain unverified locally. The GitHub Actions workflow includes these container checks. GitHub submission and hosted CI have not run.
