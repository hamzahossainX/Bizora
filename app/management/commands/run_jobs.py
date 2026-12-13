"""
Lightweight database-backed background job runner.
Usage:
  python manage.py run_jobs --once
  python manage.py run_jobs --with-scheduler
"""
from __future__ import annotations

import logging
import time
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from app.models import BackgroundJob

logger = logging.getLogger(__name__)


def dispatch_job(job: BackgroundJob) -> dict:
    """Execute a single BackgroundJob by kind."""
    kind = job.kind
    payload = job.payload or {}
    if kind == 'generate_drafts':
        from app.services.marketing_jobs import run_generate_drafts_job
        return run_generate_drafts_job(job.business, payload)
    if kind == 'render_media':
        from app.services.marketing_jobs import run_render_media_job
        return run_render_media_job(job.business, payload)
    if kind == 'publish_draft':
        from app.services.marketing_jobs import run_publish_draft_job
        return run_publish_draft_job(job.business, payload)
    if kind == 'confirm_order_call':
        from app.services.order_calls import run_confirm_order_call_job
        return run_confirm_order_call_job(job.business, payload)
    raise ValueError(f'Unknown job kind: {kind}')


def process_next_job() -> bool:
    """Claim and run one due queued BackgroundJob. Returns True if a job was processed."""
    now = timezone.now()
    with transaction.atomic():
        job = (
            BackgroundJob.objects.select_for_update(skip_locked=True)
            .filter(status='queued', run_after__lte=now)
            .order_by('run_after', 'id')
            .first()
        )
        if not job:
            return False
        job.status = 'running'
        job.attempts += 1
        job.save(update_fields=['status', 'attempts', 'updated_at'])

    try:
        result = dispatch_job(job)
        job.status = 'succeeded'
        job.result = result if isinstance(result, dict) else {'result': str(result)}
        job.last_error = ''
        job.save(update_fields=['status', 'result', 'last_error', 'updated_at'])
    except Exception as exc:
        err_msg = str(exc)[:500]
        job.last_error = err_msg
        if job.attempts < job.max_attempts:
            backoff_seconds = (2 ** job.attempts) * 30
            job.status = 'queued'
            job.run_after = timezone.now() + timedelta(seconds=backoff_seconds)
        else:
            job.status = 'failed'
        job.save(update_fields=['status', 'last_error', 'run_after', 'updated_at'])
        logger.warning('BackgroundJob id=%s kind=%s failed: %s', job.id, job.kind, err_msg)
    return True


def run_due_jobs(limit: int = 50) -> int:
    processed = 0
    while processed < limit and process_next_job():
        processed += 1
    return processed


class Command(BaseCommand):
    help = 'Run queued BackgroundJob records.'

    def add_arguments(self, parser):
        parser.add_argument('--once', action='store_true', help='Process due jobs once and exit.')
        parser.add_argument('--sleep', type=float, default=3.0, help='Seconds to sleep between polls.')
        parser.add_argument('--with-scheduler', action='store_true', help='Also enqueue daily scheduled drafts.')

    def handle(self, *args, **options):
        once = options['once']
        sleep_s = options['sleep']
        with_scheduler = options['with_scheduler']

        if once:
            if with_scheduler:
                from app.services.marketing_jobs import enqueue_scheduled_drafts
                enqueue_scheduled_drafts()
            count = run_due_jobs()
            self.stdout.write(f'Processed {count} job(s).')
            return

        self.stdout.write('Starting BackgroundJob runner...')
        last_messenger_heal_ts = 0.0
        while True:
            if with_scheduler:
                try:
                    from app.services.marketing_jobs import enqueue_scheduled_drafts
                    enqueue_scheduled_drafts()
                except Exception as exc:
                    logger.warning('Scheduler tick error: %s', str(exc))
                if time.time() - last_messenger_heal_ts >= 21600:
                    try:
                        from app.services.messenger_service import self_heal_messenger_connections
                        self_heal_messenger_connections()
                        last_messenger_heal_ts = time.time()
                    except Exception as exc:
                        logger.warning('Messenger self-heal tick error: %s', str(exc))
            run_due_jobs()
            time.sleep(sleep_s)
