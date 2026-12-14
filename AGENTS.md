# Working on DevTrace

Preserve the native workflow in README.md and the scoped contracts in ARCHITECTURE.md. Follow IMPLEMENTATION_PLAN.md for acceptance criteria and record verified changes in DEVELOPMENT_LOG.md.

- Run the API from backend with Python 3.12 and one Uvicorn worker. Keep embedded SQLite and the bounded in-process scheduler as the local defaults. Treat the v1 schema snapshot as immutable for future migrations.
- Keep HTTP routers in app/api, security and database setup in core, immutable schema declarations in models, validation in schemas, ownership and pagination in repositories, transport and analytics in services, and scheduled execution in workers.
- Keep route views in frontend/src/pages, shared UI in components, workflows in features, clients in services and payload types in types. Run npm ci from frontend using the committed lockfile.
- Project and endpoint queries must check the authenticated owner and parent. Use only the reviewed transport for user-directed requests. Keep TLS verification and destination pinning enabled.
- Normalize times to UTC Unix seconds. Bound requests, scheduled work, retention batches and history pages. Exercise restart recovery, duplicate claims and incident idempotency when modifying the scheduler.
- Mock external HTTP in tests. Keep fixture executors in backend/tests and out of production images. Keep secrets, local databases, encryption keys and session cookies out of logs and version control.
- Maintain pyproject.toml and uv.lock together. Export requirements.txt using the command in CI. Run the README checks and the browser journey for workflow changes.
- Publication, external deployment and destructive operations require explicit maintainer authorization. The configured local Git remote does not authorize a push.
