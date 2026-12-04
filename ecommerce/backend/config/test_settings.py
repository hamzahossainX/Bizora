"""Fast, isolated settings for the Django test suite.

Use ``python manage.py test --settings=config.test_settings`` so tests never
try to create a test database on the production Supabase connection.
"""

from config.settings import *  # noqa: F403

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": ":memory:",
    }
}

STOREFRONT_ASYNC_WEBHOOK_DISPATCH = False
