"""WSGI config for DHUArrow project."""
import os
from pathlib import Path
import sys

from django.core.wsgi import get_wsgi_application
from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

env_file = ROOT_DIR / ".env"
if env_file.exists():
    load_dotenv(env_file)

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.prod")
application = get_wsgi_application()

# Vercel Python runtime looks for `app` or `application`
app = application
