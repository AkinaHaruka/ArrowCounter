"""Test settings (supports in-memory SQLite when PostgreSQL is unavailable locally)."""
import os

from .base import *  # noqa: F401, F403

DEBUG = False
WECHAT_MOCK_LOGIN = True
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.MD5PasswordHasher",
]

if os.getenv("TEST_USE_POSTGRES", "False").lower() not in ("1", "true", "yes"):
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": ":memory:",
        }
    }
