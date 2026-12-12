import io
import json
import tempfile
from decimal import Decimal
from pathlib import Path
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from app import models as m
from app.management.commands.run_jobs import run_due_jobs
from app.services.autopilot_config import update_feature_config
from app.services.messenger_crypto import encrypt_token


class AutopilotPhase3Tests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.owner_a = User.objects.create_user(username='p3_owner_a', password='pw')
        self.owner_b = User.objects.create_user(username='p3_owner_b', password='pw')
        self.biz_a = m.Business.objects.create(name='P3 Biz A', slug='p3-biz-a')
        self.biz_b = m.Business.objects.create(name='P3 Biz B', slug='p3-biz-b')
        m.BusinessMembership.objects.create(business=self.biz_a, user=self.owner_a, role='OWNER', is_active=True)
        m.BusinessMembership.objects.create(business=self.biz_b, user=self.owner_b, role='OWNER', is_active=True)

        self.prod = m.Product.objects.create(
            business=self.biz_a,
            sku='P3-SKU',
            name='P3 Kurta',
            price=Decimal('1990.00'),
            inventory_quantity=15,
            status='ACTIVE',
        )
        self.draft = m.MarketingDraft.objects.create(
            business=self.biz_a,
            product=self.prod,
            kind='image',
            status='draft',
            caption='P3 Kurta — 1990.00',
            media_file='marketing/1/test.jpg',
            media_type='image/jpeg',
        )

    def test_approve_blocked_when_publishing_off_and_cross_tenant_denied(self):
        self.client.force_login(self.owner_a)
        res = self.client.post(f'/api/businesses/{self.biz_a.pk}/marketing/drafts/{self.draft.pk}/approve/')
        self.assertEqual(res.status_code, 400)

        # Cross-tenant denial
        self.client.force_login(self.owner_b)
        update_feature_config(self.biz_a, 'publishing', enabled=True)
        denied = self.client.post(f'/api/businesses/{self.biz_a.pk}/marketing/drafts/{self.draft.pk}/approve/')
        self.assertIn(denied.status_code, (403, 404))

    @patch('app.services.marketing_publisher.urllib.request.urlopen')
    def test_approve_and_publish_photo_mocked_graph(self, mock_urlopen):
        enc_key = '35868e2e927d06acff5dee903755f4033dfc1d31c3acbdde4722bfae4f1a9725'
        with override_settings(MESSENGER_ENCRYPTION_KEY=enc_key):
            src, _ = m.IntegrationSource.objects.get_or_create(key='meta_messenger', defaults={'name': 'Meta Messenger'})
            m.IntegrationConnection.objects.create(
                business=self.biz_a,
                integration_source=src,
                channel='MESSENGER',
                status='CONNECTED',
                external_account_id='1094826083705048',
                config={'page_access_token_enc': encrypt_token('fake-page-token')},
            )
            update_feature_config(self.biz_a, 'publishing', enabled=True)

            mock_resp = MagicMock()
            mock_resp.read.return_value = json.dumps({'id': 'photo_123', 'post_id': '1094826083705048_999'}).encode()
            mock_resp.__enter__.return_value = mock_resp
            mock_urlopen.return_value = mock_resp

            with tempfile.TemporaryDirectory() as tmpdir:
                img_path = Path(tmpdir) / 'marketing' / '1' / 'test.jpg'
                img_path.parent.mkdir(parents=True, exist_ok=True)
                img_path.write_bytes(b'\xff\xd8\xff\xe0' + b'0' * 3000)

                with override_settings(MEDIA_ROOT=tmpdir):
                    self.client.force_login(self.owner_a)
                    res = self.client.post(f'/api/businesses/{self.biz_a.pk}/marketing/drafts/{self.draft.pk}/approve/')
                    self.assertEqual(res.status_code, 202)
                    run_due_jobs(limit=5)
                    self.draft.refresh_from_db()
                    self.assertEqual(self.draft.status, 'published')
                    self.assertEqual(self.draft.facebook_post_id, '1094826083705048_999')
