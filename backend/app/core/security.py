import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from collections import OrderedDict, deque

from cryptography.fernet import Fernet
from fastapi import HTTPException


class Secrets:
    def __init__(self, folder):
        key = os.environ.get("DEVTRACE_KEY")
        if key is None:
            path = folder / "master.key"
            try:
                fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            except FileExistsError:
                key = path.read_bytes()
            else:
                with os.fdopen(fd, "wb") as out:
                    key = Fernet.generate_key()
                    out.write(key)
        self.cipher = Fernet(key)
        self.signing = hmac.digest(
            base64.urlsafe_b64decode(key), b"devtrace-access-v1", "sha256"
        )

    def seal(self, value):
        return self.cipher.encrypt(json.dumps(value).encode()).decode()

    def open(self, value):
        return json.loads(self.cipher.decrypt(value))


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def new_refresh():
    return secrets.token_urlsafe(48)


class Limits:
    """Bounded sliding windows. Used on the single ASGI event loop."""

    def __init__(self):
        self.entries = OrderedDict()

    def check(self, key, maximum, window):
        now = time.monotonic()
        times = self.entries.setdefault(key, deque())
        while times and times[0] <= now - window:
            times.popleft()
        if len(times) >= maximum:
            raise HTTPException(429, "Too many requests. Try again shortly.")
        times.append(now)
        self.entries.move_to_end(key)
        if len(self.entries) > 10000:
            self.entries.popitem(last=False)
