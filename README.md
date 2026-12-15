# DevTrace

## GitHub Pages demo

The `static-demo` branch builds a browser-only preview. Run `npm ci`, `npm run build:pages` and `npm run test:pages` from frontend with Playwright Chromium installed. On Windows, set `$env:DEVTRACE_BROWSER_CHANNEL = "msedge"` to use Edge. To preview manually, run `npm exec -- vite preview --base /DevTrace/` and open the displayed project URL.

The demo stores projects in this browser and simulates manual checks and playground requests. Use sample data only. A URL path ending in `/unavailable` returns a simulated 503. Other paths return a simulated 200. Set the failure threshold to one and run a manual check to inspect an incident, then change the path and check again to see recovery. Scheduled live monitoring requires the native app.

The deployment workflow runs on `main` after successful verification of a push to this branch. It builds the exact verified commit. Manual runs on main use the current static-demo tip.

**Monitor. Debug. Understand.**

DevTrace is a local workspace for testing HTTP requests, monitoring public API endpoints and investigating incidents. Run one Python worker and a frontend dev server. SQLite stores the workspace on disk. No paid API, Docker installation or external database is required.

## Run on Windows

Use Python 3.12 and Node.js 22.12 or later. For a new checkout, run the following once from DevTrace in PowerShell.

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --no-cache-dir -r requirements.txt
cd ..\frontend
npm.cmd ci --no-audit --no-fund
```

Open two terminals at the repository root. Start the backend in the first.

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app
```

With the backend virtual environment active, use `python -m uvicorn app.main:app`. Start the frontend in the second terminal.

```powershell
cd frontend
npm run dev
```

Open [the workspace](http://127.0.0.1:5173). Use `npm.cmd run dev` if PowerShell blocks the npm shim. Stop each process with Ctrl+C. Monitoring runs while Uvicorn is running.

## First workflow

1. Create a local account using an email and a password of at least 12 characters.
2. Create a project. Choose **Add endpoint**, enter a public HTTP(S) URL that you own or have permission to check, then set the expected status, interval, timeout and incident thresholds.
3. Open **Endpoints** to inspect check history, run an immediate check or edit a monitor. Clear **Enable scheduled checks** to pause it.
4. Use **Playground** to send requests with parameters, headers, bearer credentials and text or JSON bodies. View bounded response previews and open **History** for persisted metadata.
5. Open **Overview** for measured availability, mean and P95 latency, check outcomes and endpoint health. Choose a time range. Missing measurements display a dash.
6. Open **Incidents** for failures and recovery timelines. Choose **Diagnose** on a failed check or request to see observed evidence, possible causes and troubleshooting steps.

Use the project selector to switch workspaces and Settings to change theme or sign out. Interactive API contracts are available at [FastAPI docs](http://127.0.0.1:8000/docs).

## Architecture

```mermaid
flowchart LR
  Web[React and Vite] --> API[FastAPI on Uvicorn]
  API --> SQLite[(SQLite)]
  API --> Runner[Bounded HTTPX executor]
  API --> Monitor[In-process scheduler]
  Monitor --> Runner
  Monitor --> SQLite
  Runner --> Public[Validated public HTTP or HTTPS]
```

The frontend uses TypeScript, React Router, TanStack Query, Tailwind, Radix-based controls, Lucide and a lazy-loaded Recharts dashboard. SQLAlchemy Core and Alembic manage SQLite. Argon2id hashes passwords. PyJWT signs access tokens and Fernet encrypts stored monitor destinations and credentials. See [architecture](ARCHITECTURE.md).

## Data, migrations and configuration

The first backend startup upgrades an empty SQLite database to the latest Alembic revision. To run or inspect migrations manually, work in backend and use `.\.venv\Scripts\python.exe -m alembic upgrade head` or `.\.venv\Scripts\python.exe -m alembic current`. Back up the private data directory with the service stopped before upgrades. Preserve the encryption key with the backup.

| Environment variable | Default and use |
| --- | --- |
| DEVTRACE_DATA_DIR | backend/.devtrace. Holds workspace.sqlite3 and the generated master.key. |
| DEVTRACE_RETENTION_DAYS | 30. Raw history, check results and attached diagnostics expire in batches. Supported range 1–365. |
| DEVTRACE_KEY | Optional Fernet key from the environment. For an existing workspace use the same key every time. |
| DEVTRACE_ORIGIN | Additional trusted browser origin for a deliberate same-origin deployment. |
| DEVTRACE_SECURE_COOKIE | Set to 1 when serving over HTTPS. Local HTTP defaults to a loopback session cookie. |
| DEVTRACE_API_PORT | Vite proxy target port, default 8000. Match Uvicorn's port when overriding. |
| DEVTRACE_SEED_EMAIL / DEVTRACE_SEED_PASSWORD | When both are set, a default account is seeded on first startup. Development only; do not use in production. |

Set variables in the launching shell, e.g. `$env:DEVTRACE_RETENTION_DAYS = "14"`. Native startup uses the process environment. The example file documents available overrides.

## Verification

From backend, install development dependencies with `uv sync --locked` (uv 0.13.15), then run `uv run pytest -q`, `uv run ruff check .` and `uv run ruff format --check .`. API tests use disposable SQLite databases and controlled HTTP fixtures.

From frontend, run `npm test`, `npm run format:check` and `npm run build`. To run the complete browser journey on Windows with installed Edge, use the following commands.

```powershell
$env:DEVTRACE_BROWSER_CHANNEL = "msedge"
npm run test:e2e
```

Alternatively use Playwright's Chromium installation. The browser test starts isolated services on loopback ports 14173 and 18481. It checks registration, projects, monitoring, diagnosis, recovery, playground history, session restoration, mobile navigation and logout. It never uses your workspace database.

## Optional containers

On a machine with Docker Compose v2, `docker compose up --build --wait` builds the API and web images and serves the workspace on port 5173. SQLite persists in the workspace volume. `docker compose down` stops the services. Container verification status is recorded in the [development log](DEVELOPMENT_LOG.md).

## Security and operating limits

Run one Uvicorn process on loopback. Each scheduled check competes for bounded outbound capacity. Three requests can be in flight and the dispatcher handles one scheduled monitor at a time. Slow checks can delay other due monitors. Suspended machines and stopped services collect no samples. Availability is sample-based. Scheduled methods with side effects require particular care because an interrupted request may already have reached the upstream service.

Local and private destinations are blocked, including other apps on your laptop. The test suite injects a controlled fixture without changing the production destination policy. Response bodies are transient. Projects, history and diagnostics are owner-scoped. Protect the workspace directory with OS permissions, especially the key file. See [security](SECURITY.md).

## Release scope

The native single-user-machine deployment supports multiple isolated local accounts. Distributed workers, external alert delivery and hosted deployment are future work. GitHub submission awaits maintainer testing and explicit authorization. See the [phase plan](IMPLEMENTATION_PLAN.md), [development log](DEVELOPMENT_LOG.md) and [MIT license](LICENSE).
