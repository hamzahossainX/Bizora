from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("app", "0012_messenger_connection_invariants"),
    ]

    operations = [
        migrations.RunSQL(
            sql="DROP TABLE IF EXISTS app_businessmembership;",
            reverse_sql=migrations.RunSQL.noop,
        ),
    ]
