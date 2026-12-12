"""Local development configuration; uses PostgreSQL (Supabase/local) with HTTP-friendly dev cookies."""
import os
import secrets

os.environ.setdefault('SECRET_KEY', os.environ.get('DJANGO_SECRET_KEY') or secrets.token_urlsafe(48))
os.environ.setdefault('DEBUG', '1' if os.environ.get('DJANGO_DEBUG', '1') == '1' else '0')

from .settings import *  # noqa: F403
from .settings import REST_FRAMEWORK

SECRET_KEY = os.environ.get('SECRET_KEY') or os.environ.get('DJANGO_SECRET_KEY') or secrets.token_urlsafe(48)
DEBUG = os.environ.get('DJANGO_DEBUG', '1') == '1'
SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SECURE = not DEBUG
ALLOWED_HOSTS = ['localhost', '127.0.0.1', 'testserver']

META_GRAPH_API_VERSION = os.environ.get("META_GRAPH_API_VERSION", "v27.0")
META_APP_ID = os.environ.get("META_APP_ID")
META_APP_SECRET = os.environ.get("META_APP_SECRET")
META_VERIFY_TOKEN = os.environ.get("META_VERIFY_TOKEN")
META_OAUTH_CONFIG_ID = os.environ.get("META_OAUTH_CONFIG_ID")
META_OAUTH_SCOPES = os.environ.get(
    "META_OAUTH_SCOPES",
    "pages_show_list,pages_messaging,pages_read_engagement,pages_manage_metadata,pages_manage_posts",
)
MESSENGER_ENCRYPTION_KEY = os.environ.get("MESSENGER_ENCRYPTION_KEY")

REST_FRAMEWORK = {**REST_FRAMEWORK, 'DEFAULT_PERMISSION_CLASSES': [
    'rest_framework.permissions.IsAuthenticated',
], 'DEFAULT_AUTHENTICATION_CLASSES': [
    'rest_framework.authentication.SessionAuthentication',
    'rest_framework.authentication.BasicAuthentication',
], 'TEST_REQUEST_DEFAULT_FORMAT': 'json'}
