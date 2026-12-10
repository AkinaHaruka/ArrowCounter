"""Base Django settings for Arrow backend."""
from datetime import timedelta
import os
from pathlib import Path
import sys
from urllib.parse import parse_qs, unquote, urlparse

BASE_DIR = Path(__file__).resolve().parent.parent.parent
IS_VERCEL = bool(os.getenv("VERCEL"))

SECRET_KEY = os.getenv(
    "DJANGO_SECRET_KEY",
    "django-insecure-change-me-in-production-arrow",
)

DEBUG = os.getenv("DJANGO_DEBUG", "False").lower() in ("1", "true", "yes")

ALLOWED_HOSTS = [
    host.strip()
    for host in os.getenv("DJANGO_ALLOWED_HOSTS", "127.0.0.1,localhost").split(",")
    if host.strip()
]
if IS_VERCEL:
    if ".vercel.app" not in ALLOWED_HOSTS:
        ALLOWED_HOSTS.append(".vercel.app")
    vercel_url = os.getenv("VERCEL_URL", "").strip()
    if vercel_url and vercel_url not in ALLOWED_HOSTS:
        ALLOWED_HOSTS.append(vercel_url)

INSTALLED_APPS = [
    "unfold",
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third-party
    "corsheaders",
    "rest_framework",
    "rest_framework_simplejwt",
    "django_filters",
    "drf_spectacular",
    # Local apps
    "apps.common",
    "apps.accounts",
    "apps.classes",
    "apps.scoring",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

# Database (PostgreSQL default, first-class Neon / Vercel Postgres support,
# or optional SQLite for local dry-run if DB_ENGINE=sqlite)
DB_ENGINE = os.getenv("DB_ENGINE", "postgresql").lower()
_IS_MIGRATION_CMD = any(
    cmd in sys.argv for cmd in ("migrate", "showmigrations", "sqlmigrate")
)

if _IS_MIGRATION_CMD:
    DATABASE_URL = (
        os.getenv("DATABASE_URL_UNPOOLED")
        or os.getenv("POSTGRES_URL_NON_POOLING")
        or os.getenv("DATABASE_URL")
        or os.getenv("POSTGRES_URL")
        or ""
    ).strip()
else:
    DATABASE_URL = (
        os.getenv("DATABASE_URL")
        or os.getenv("POSTGRES_URL")
        or os.getenv("DATABASE_URL_UNPOOLED")
        or os.getenv("POSTGRES_URL_NON_POOLING")
        or ""
    ).strip()

UNPOOLED_DATABASE_URL = (
    os.getenv("DATABASE_URL_UNPOOLED")
    or os.getenv("POSTGRES_URL_NON_POOLING")
    or ""
).strip()


def _build_pg_config_from_url(url: str) -> dict:
    parsed_db = urlparse(url)
    db_host = parsed_db.hostname or "127.0.0.1"
    is_neon = db_host.endswith(".neon.tech")
    is_pooled = "-pooler." in db_host
    db_options = {k: v[-1] for k, v in parse_qs(parsed_db.query).items() if v}
    if is_neon or IS_VERCEL:
        db_options.setdefault("sslmode", "require")
        db_options.setdefault(
            "connect_timeout",
            int(os.getenv("DB_CONNECT_TIMEOUT", "10")),
        )
    default_conn_max_age = "0" if (IS_VERCEL or is_pooled) else "60"
    return {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": unquote(parsed_db.path.lstrip("/")),
        "USER": unquote(parsed_db.username or ""),
        "PASSWORD": unquote(parsed_db.password or ""),
        "HOST": db_host,
        "PORT": str(parsed_db.port or 5432),
        "CONN_MAX_AGE": int(os.getenv("DB_CONN_MAX_AGE", default_conn_max_age)),
        "CONN_HEALTH_CHECKS": True,
        "DISABLE_SERVER_SIDE_CURSORS": is_pooled or IS_VERCEL,
        "OPTIONS": db_options,
    }


if DB_ENGINE == "sqlite":
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR / "db.sqlite3",
        }
    }
elif DATABASE_URL:
    DATABASES = {
        "default": _build_pg_config_from_url(DATABASE_URL),
    }
    if UNPOOLED_DATABASE_URL and UNPOOLED_DATABASE_URL != DATABASE_URL:
        DATABASES["unpooled"] = _build_pg_config_from_url(UNPOOLED_DATABASE_URL)
else:
    db_host = os.getenv("PGHOST") or os.getenv("DB_HOST", "127.0.0.1")
    is_neon = db_host.endswith(".neon.tech")
    is_pooled = "-pooler." in db_host
    db_options = {}
    if is_neon or IS_VERCEL:
        db_options["sslmode"] = os.getenv("PGSSLMODE", "require")
        db_options["connect_timeout"] = int(os.getenv("DB_CONNECT_TIMEOUT", "10"))
    default_conn_max_age = "0" if (IS_VERCEL or is_pooled) else "60"
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": os.getenv("PGDATABASE") or os.getenv("DB_NAME", "arrow"),
            "USER": os.getenv("PGUSER") or os.getenv("DB_USER", "arrow"),
            "PASSWORD": os.getenv("PGPASSWORD") or os.getenv("DB_PASSWORD", "arrow_dev_pwd"),
            "HOST": db_host,
            "PORT": os.getenv("PGPORT") or os.getenv("DB_PORT", "5432"),
            "CONN_MAX_AGE": int(os.getenv("DB_CONN_MAX_AGE", default_conn_max_age)),
            "CONN_HEALTH_CHECKS": True,
            "DISABLE_SERVER_SIDE_CURSORS": is_pooled or IS_VERCEL,
            "OPTIONS": db_options,
        }
    }

AUTH_USER_MODEL = "accounts.User"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "zh-hans"
TIME_ZONE = "Asia/Shanghai"
USE_I18N = True
USE_TZ = True

STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
WHITENOISE_USE_FINDERS = True

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Django REST Framework (Stateless JWT)
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": (
        "rest_framework.permissions.IsAuthenticated",
        "apps.common.permissions.IsPasswordChanged",
    ),
    "DEFAULT_PAGINATION_CLASS": "apps.common.pagination.StandardPageNumberPagination",
    "PAGE_SIZE": 20,
    "DEFAULT_FILTER_BACKENDS": (
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ),
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "EXCEPTION_HANDLER": "apps.common.exceptions.custom_exception_handler",
    "DATETIME_FORMAT": "%Y-%m-%dT%H:%M:%S%z",
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(
        minutes=int(os.getenv("JWT_ACCESS_TOKEN_MINUTES", "120"))
    ),
    "REFRESH_TOKEN_LIFETIME": timedelta(
        days=int(os.getenv("JWT_REFRESH_TOKEN_DAYS", "30"))
    ),
    "ROTATE_REFRESH_TOKENS": False,
    "BLACKLIST_AFTER_ROTATION": False,
    "UPDATE_LAST_LOGIN": True,
    # Embed a hash of the user's password hash in every token and reject it once the password
    # changes (self-change or teacher reset), keeping auth stateless (no blacklist table).
    "CHECK_REVOKE_TOKEN": True,
    "ALGORITHM": "HS256",
    "AUTH_HEADER_TYPES": ("Bearer",),
    "USER_ID_FIELD": "id",
    "USER_ID_CLAIM": "user_id",
}

SPECTACULAR_SETTINGS = {
    "TITLE": "Arrow 射箭计分系统 API",
    "DESCRIPTION": "前后端分离射箭环数记录、扫码代记、班级花名册批量导入、任务与考试管理系统 RESTful API",
    "VERSION": "2.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
}

# Business settings
PROXY_QR_EXPIRE_SECONDS = int(os.getenv("PROXY_QR_EXPIRE_SECONDS", "300"))
EXPORT_LINK_EXPIRE_SECONDS = int(os.getenv("EXPORT_LINK_EXPIRE_SECONDS", "180"))

# Strictly require encrypted password payloads by default (set True only for legacy CLI debugging)
AUTH_ALLOW_PLAINTEXT_PASSWORD = os.getenv("AUTH_ALLOW_PLAINTEXT_PASSWORD", "False").lower() in (
    "1",
    "true",
    "yes",
)

# CORS (Cloudflare Pages / Mobile H5 SPA cross-origin support)
CORS_ALLOWED_ORIGINS = [
    origin.strip().rstrip("/")
    for origin in os.getenv("CORS_ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
]
CORS_ALLOW_ALL_ORIGINS = os.getenv("CORS_ALLOW_ALL_ORIGINS", "False").lower() in ("1", "true", "yes")
CORS_EXPOSE_HEADERS = [
    "Content-Disposition",
    "X-Import-Total",
    "X-Import-Created",
    "X-Import-Existing",
    "X-Import-Skipped",
    "X-Reset-Count",
]

CSRF_TRUSTED_ORIGINS = [
    origin.strip().rstrip("/")
    for origin in os.getenv("CSRF_TRUSTED_ORIGINS", "").split(",")
    if origin.strip()
]
if IS_VERCEL and "https://*.vercel.app" not in CSRF_TRUSTED_ORIGINS:
    CSRF_TRUSTED_ORIGINS.append("https://*.vercel.app")

# Django Unfold modern admin theme
UNFOLD = {
    "SITE_TITLE": "Arrow 射箭计分后台",
    "SITE_HEADER": "Arrow 射箭计分",
    "SITE_SUBHEADER": "高校射箭课程与成绩管理",
    "SHOW_HISTORY": False,
    "SHOW_VIEW_ON_SITE": False,
    "COLORS": {
        "primary": {
            "50": "238 244 250",
            "100": "217 230 242",
            "200": "179 205 229",
            "300": "134 174 211",
            "400": "87 137 186",
            "500": "52 103 156",
            "600": "35 75 116",
            "700": "28 62 97",
            "800": "22 50 79",
            "900": "17 39 62",
            "950": "11 25 41",
        },
    },
    "SIDEBAR": {
        "show_search": False,
        "show_all_applications": False,
        "navigation": [
            {
                "title": "教务与账号",
                "separator": False,
                "items": [
                    {
                        "title": "用户管理",
                        "icon": "person",
                        "link": "/admin/accounts/user/",
                        "permission": lambda request: request.user.is_superuser,
                    },
                    {
                        "title": "班级管理",
                        "icon": "school",
                        "link": "/admin/classes/archeryclass/",
                    },
                    {
                        "title": "班级花名册",
                        "icon": "groups",
                        "link": "/admin/classes/classmembership/",
                    },
                ],
            },
            {
                "title": "教学与成绩",
                "separator": True,
                "items": [
                    {
                        "title": "任务与考试",
                        "icon": "assignment",
                        "link": "/admin/classes/archerytask/",
                    },
                    {
                        "title": "计分记录",
                        "icon": "track_changes",
                        "link": "/admin/scoring/scoringsession/",
                    },
                ],
            },
        ],
    },
}
