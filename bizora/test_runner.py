"""Custom Django test runner ensuring pooled PostgreSQL connections release test DBs on teardown."""

from django.test.runner import DiscoverRunner


class BizoraDiscoverRunner(DiscoverRunner):
    """DiscoverRunner that force-drops PostgreSQL test DBs when a pooler keeps idle sessions."""

    def teardown_databases(self, old_config, **kwargs):
        remaining = []
        for connection, old_name, destroy in old_config:
            if destroy and not self.keepdb and connection.vendor == "postgresql":
                test_db_name = connection.settings_dict.get("NAME")
                connection.close()
                try:
                    with connection._nodb_cursor() as cursor:
                        cursor.execute(
                            f"DROP DATABASE IF EXISTS {connection.ops.quote_name(test_db_name)} WITH (FORCE)"
                        )
                    connection.settings_dict["NAME"] = old_name
                    remaining.append((connection, old_name, False))
                    continue
                except Exception:
                    pass
            remaining.append((connection, old_name, destroy))
        return super().teardown_databases(remaining, **kwargs)
