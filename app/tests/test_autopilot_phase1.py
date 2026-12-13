from django.contrib.auth import get_user_model
from django.test import TestCase

from app import models as m
from app.management.commands.run_jobs import run_due_jobs
from app.services.autopilot_config import (
    feature_enabled,
    get_feature_config,
    increment_usage,
    update_feature_config,
)


class AutopilotPhase1Tests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.owner = User.objects.create_user(username='ap_owner', password='pw')
        self.viewer = User.objects.create_user(username='ap_viewer', password='pw')
        self.biz = m.Business.objects.create(name='Autopilot Biz', slug='autopilot-biz')
        self.other_biz = m.Business.objects.create(name='Other Biz', slug='other-biz')
        m.BusinessMembership.objects.create(business=self.biz, user=self.owner, role='OWNER', is_active=True)
        m.BusinessMembership.objects.create(business=self.biz, user=self.viewer, role='VIEWER', is_active=True)

    def test_feature_defaults_and_toggle_api(self):
        self.assertTrue(feature_enabled(self.biz, 'inbox'))
        self.assertTrue(feature_enabled(self.biz, 'marketing_drafts'))
        self.assertFalse(feature_enabled(self.biz, 'publishing'))
        self.assertFalse(feature_enabled(self.biz, 'order_calls'))

        # Viewer denied
        self.client.force_login(self.viewer)
        denied = self.client.get(f'/api/businesses/{self.biz.pk}/settings/features/')
        self.assertEqual(denied.status_code, 403)

        # Owner allowed
        self.client.force_login(self.owner)
        res = self.client.get(f'/api/businesses/{self.biz.pk}/settings/features/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.json()['modules']), 6)

        patch = self.client.patch(
            f'/api/businesses/{self.biz.pk}/settings/features/',
            data={'module_key': 'publishing', 'enabled': True, 'config': {'daily_cap': 8}},
            content_type='application/json',
        )
        self.assertEqual(patch.status_code, 200)
        self.assertTrue(feature_enabled(self.biz, 'publishing'))
        self.assertEqual(get_feature_config(self.biz, 'publishing')['daily_cap'], 8)
        self.assertTrue(m.AuditLog.objects.filter(business=self.biz, action='feature_config.updated').exists())

    def test_usage_counter_and_background_job_retries(self):
        increment_usage(self.biz, 'llm_calls', 2)
        self.client.force_login(self.owner)
        res = self.client.get(f'/api/businesses/{self.biz.pk}/settings/usage/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()['metrics']['llm_calls']['used'], 2)

        # Unknown job kind retries and eventually fails
        job = m.BackgroundJob.objects.create(business=self.biz, kind='unknown_kind', max_attempts=2)
        run_due_jobs(limit=5)
        job.refresh_from_db()
        self.assertEqual(job.attempts, 1)
        self.assertEqual(job.status, 'queued')
        self.assertIn('Unknown job kind', job.last_error)
