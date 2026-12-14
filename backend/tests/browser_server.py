"""Disposable localhost API for Playwright. Production never imports this entry point."""

from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn

from app.main import create_app
from tests.fixture_service import fixture_executor

if __name__ == "__main__":
    with TemporaryDirectory(prefix="devtrace-browser-") as directory:
        uvicorn.run(
            create_app(Path(directory), fixture_executor()),
            host="127.0.0.1",
            port=18481,
            access_log=False,
        )
