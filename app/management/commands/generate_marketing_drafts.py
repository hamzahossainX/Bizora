from django.core.management.base import BaseCommand

from app.management.commands.run_jobs import run_due_jobs
from app.models import BackgroundJob, Business


class Command(BaseCommand):
    help = 'Generate marketing drafts for a business and render their media.'

    def add_arguments(self, parser):
        parser.add_argument('--business', type=int, required=True, help='Business ID')
        parser.add_argument('--count', type=int, default=3, help='Number of drafts to generate')

    def handle(self, *args, **options):
        biz = Business.objects.get(pk=options['business'])
        BackgroundJob.objects.create(
            business=biz,
            kind='generate_drafts',
            payload={'count': options['count']},
        )
        processed = run_due_jobs(limit=20)
        self.stdout.write(f'Generated drafts and processed {processed} job(s) for business {biz.id}.')
