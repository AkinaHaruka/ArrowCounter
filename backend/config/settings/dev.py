"""Development settings."""
import os

from .base import *  # noqa: F401, F403

DEBUG = True
ALLOWED_HOSTS = ["*"]
CORS_ALLOW_ALL_ORIGINS = True
WECHAT_MOCK_LOGIN = os.getenv("WECHAT_MOCK_LOGIN", "True").lower() in ("1", "true", "yes")
