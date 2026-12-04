"""Settings for the standalone Aurelo storefront API.

Configuration is read from the process environment. A local ``.env`` file is
loaded when present; real environment variables always win.
"""

from __future__ import annotations

import os
from pathlib import Path
from urllib.parse import parse_qsl, unquote, urlsplit

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent


def _load_dotenv(path: Path) -> None:
    if not path.is_file():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        if key:
            os.environ.setdefault(key, value)


_load_dotenv(BASE_DIR / ".env")


def _env_flag(name: str, default: bool) -> bool:
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


def _env_int(name: str, default: int) -> int:
    value = os.environ.get(name)
    if not value:
        return default
    try:
        return int(value)
    except ValueError as exc:
        raise ImproperlyConfigured(f"{name} must be an integer.") from exc


DEBUG = _env_flag("DEBUG", default=True)

SECRET_KEY = os.environ.get("SECRET_KEY", "")
if not SECRET_KEY:
    if DEBUG:
        SECRET_KEY = "dev-only-storefront-secret-change-me"
    else:
        raise ImproperlyConfigured("SECRET_KEY must be set when DEBUG=False.")

_DEV_SECRET_PREFIXES = ("django-insecure", "replace", "dev-only")
if not DEBUG and SECRET_KEY.startswith(_DEV_SECRET_PREFIXES):
    raise ImproperlyConfigured("SECRET_KEY must be a real secret when DEBUG=False.")

ALLOWED_HOSTS = [
    host.strip()
    for host in os.environ.get("ALLOWED_HOSTS", "127.0.0.1,localhost,testserver").split(",")
    if host.strip()
]

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "storefront",
    "backoffice",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "storefront.middleware.RequestIdMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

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

# The storefront API is reached through the Next.js same-origin rewrite, so no
# CORS layer is needed. Customer sessions use JWT cookies instead of Django's
# session framework.
DATABASES: dict[str, dict] = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": os.environ.get("STOREFRONT_DB_PATH", BASE_DIR / "db.sqlite3"),
    }
}

_database_url = os.environ.get("DATABASE_URL", "").strip()
_db_schema = os.environ.get("STOREFRONT_DB_SCHEMA", "").strip()
if _database_url:
    _parsed = urlsplit(_database_url)
    if (
        _parsed.scheme not in ("postgres", "postgresql")
        or not _parsed.hostname
        or not _parsed.path.strip("/")
    ):
        raise ImproperlyConfigured("DATABASE_URL must be a valid PostgreSQL connection URI.")
    _db_name = unquote(_parsed.path.lstrip("/"))
    _pg_options = dict(parse_qsl(_parsed.query))
    if _db_schema and "options" not in _pg_options:
        _pg_options["options"] = f"-c search_path={_db_schema}"
    DATABASES["default"] = {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": _db_name,
        "USER": unquote(_parsed.username or ""),
        "PASSWORD": unquote(_parsed.password or ""),
        "HOST": _parsed.hostname,
        "PORT": str(_parsed.port or 5432),
        "OPTIONS": _pg_options,
        "TEST": {
            # Supabase users usually cannot CREATE DATABASE. Point this at a
            # pre-created empty database when running tests against PostgreSQL.
            "NAME": os.environ.get("STOREFRONT_TEST_DB_NAME", f"test_{_db_name}"),
        },
    }
elif os.environ.get("POSTGRES_DB"):
    _pg_options = {"options": f"-c search_path={_db_schema}"} if _db_schema else {}
    DATABASES["default"] = {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.environ.get("POSTGRES_DB", "karughor_store"),
        "USER": os.environ.get("POSTGRES_USER", "postgres"),
        "PASSWORD": os.environ.get("POSTGRES_PASSWORD", ""),
        "HOST": os.environ.get("POSTGRES_HOST", "127.0.0.1"),
        "PORT": os.environ.get("POSTGRES_PORT", "5432"),
        "OPTIONS": _pg_options,
    }

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 8},
    },
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
MEDIA_URL = "/v1/media-files/"
MEDIA_ROOT = BASE_DIR / "media"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SECURE = not DEBUG
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SAMESITE = "Lax"

REST_FRAMEWORK = {
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"]
    + (["rest_framework.renderers.BrowsableAPIRenderer"] if DEBUG else []),
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.AllowAny"],
    "EXCEPTION_HANDLER": "storefront.errors.api_exception_handler",
}

STOREFRONT = {
    "SESSION_COOKIE": "aur_session",
    "CART_COOKIE": "aur_cart",
    "COOKIE_MAX_AGE": 60 * 60 * 24 * 30,
    "SECURE_COOKIES": not DEBUG,
    "JWT_SECRET": os.environ.get("STOREFRONT_JWT_SECRET") or SECRET_KEY,
    "JWT_LIFETIME_DAYS": _env_int("STOREFRONT_JWT_LIFETIME_DAYS", 30),
}

BACKOFFICE = {
    "SESSION_COOKIE": "aur_admin_session",
    "COOKIE_MAX_AGE": 60 * 60 * 12,
    "SECURE_COOKIES": not DEBUG,
    "MAX_UPLOAD_BYTES": 5 * 1024 * 1024,
    "ALLOWED_IMAGE_TYPES": ["image/jpeg", "image/png", "image/webp"],
    "MAX_IMAGES_PER_PRODUCT": 12,
    "MAX_LOGIN_ATTEMPTS": 5,
    "LOGIN_WINDOW_SECONDS": 60,
}

# Bizora transactional outbox webhook configuration
BIZORA_WEBHOOK_URL = os.environ.get("BIZORA_WEBHOOK_URL", "").strip()
BIZORA_WEBHOOK_SECRET = os.environ.get("BIZORA_WEBHOOK_SECRET", "").strip()
BIZORA_WEBHOOK_TIMEOUT_SECONDS = _env_int("BIZORA_WEBHOOK_TIMEOUT_SECONDS", 15)
BIZORA_WEBHOOK_MAX_ATTEMPTS = _env_int("BIZORA_WEBHOOK_MAX_ATTEMPTS", 5)
STOREFRONT_ASYNC_WEBHOOK_DISPATCH = _env_flag("STOREFRONT_ASYNC_WEBHOOK_DISPATCH", default=True)
STOREFRONT_PUBLIC_BASE_URL = os.environ.get("STOREFRONT_PUBLIC_BASE_URL", "").strip()
STOREFRONT_EXTERNAL_ACCOUNT_ID = os.environ.get(
    "STOREFRONT_EXTERNAL_ACCOUNT_ID", "karughor-default"
).strip()
