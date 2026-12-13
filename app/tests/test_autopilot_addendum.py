from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.files.storage import Storage
from django.test import TestCase, override_settings

from app import models as m
from app.management.commands.run_jobs import run_due_jobs
from app.services.autopilot_config import resolve_credential
from app.services.marketing_render_image import render_marketing_image
from app.services.messenger_crypto import decrypt_token, encrypt_token
from app.services.messenger_service import connect_messenger_page


class InMemoryFakeStorage(Storage):
    def __init__(self):
        self.files = {}

    def _save(self, name, content):
        self.files[name] = content.read()
        return name

    def _open(self, name, mode='rb'):
        return ContentFile(self.files[name], name=name)

    def exists(self, name):
        return name in self.files

    def delete(self, name):
        self.files.pop(name, None)

    def size(self, name):
        return len(self.files.get(name, b''))


class AutopilotAddendumTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.owner_a = User.objects.create_user(username='add_owner_a', password='pw')
        self.owner_b = User.objects.create_user(username='add_owner_b', password='pw')
        self.biz_a = m.Business.objects.create(name='Add Biz A', slug='add-biz-a')
        self.biz_b = m.Business.objects.create(name='Add Biz B', slug='add-biz-b')
        m.BusinessMembership.objects.create(business=self.biz_a, user=self.owner_a, role='OWNER', is_active=True)
        m.BusinessMembership.objects.create(business=self.biz_b, user=self.owner_b, role='OWNER', is_active=True)

        self.prod = m.Product.objects.create(
            business=self.biz_a,
            sku='ADD-001',
            name='Addendum Saree',
            price=Decimal('3200.00'),
            inventory_quantity=10,
            status='ACTIVE',
        )

    @patch('app.services.messenger_service.subscribe_page_to_webhooks', return_value=True)
    def test_multi_page_per_workspace_and_global_uniqueness(self, _mock_sub):
        enc_key = '35868e2e927d06acff5dee903755f4033dfc1d31c3acbdde4722bfae4f1a9725'
        with override_settings(MESSENGER_ENCRYPTION_KEY=enc_key):
            c1 = connect_messenger_page(self.biz_a, '111000111', 'Page One', 'tok-1')
            c2 = connect_messenger_page(self.biz_a, '222000222', 'Page Two', 'tok-2')
            self.assertEqual(c1.status, 'CONNECTED')
            self.assertEqual(c2.status, 'CONNECTED')

            self.client.force_login(self.owner_a)
            res = self.client.get(f'/api/businesses/{self.biz_a.pk}/integrations/messenger/status/')
            self.assertEqual(res.status_code, 200)
            self.assertEqual(len(res.json()['pages']), 2)

            # Page already connected to biz_a cannot be connected to biz_b
            with self.assertRaises(Exception):
                connect_messenger_page(self.biz_b, '111000111', 'Page One', 'tok-1')

    def test_cryptography_aesgcm_and_workspace_credential_resolution(self):
        enc_key = '35868e2e927d06acff5dee903755f4033dfc1d31c3acbdde4722bfae4f1a9725'
        with override_settings(MESSENGER_ENCRYPTION_KEY=enc_key):
            ct = encrypt_token('gsk_test_secret_1234')
            self.assertTrue(ct.startswith('v2.gcm.'))
            self.assertEqual(decrypt_token(ct), 'gsk_test_secret_1234')

            self.client.force_login(self.owner_a)
            put_res = self.client.put(
                f'/api/businesses/{self.biz_a.pk}/settings/credentials/',
                data={'provider': 'groq', 'value': 'gsk_test_secret_1234'},
                content_type='application/json',
            )
            self.assertEqual(put_res.status_code, 200)
            self.assertEqual(put_res.json()['last4'], '1234')
            self.assertNotIn('gsk_test_secret_1234', str(put_res.json()))
            self.assertEqual(resolve_credential(self.biz_a, 'groq', ''), 'gsk_test_secret_1234')

            # Cross-tenant isolation: owner_b cannot read biz_a credentials
            self.client.force_login(self.owner_b)
            denied = self.client.get(f'/api/businesses/{self.biz_a.pk}/settings/credentials/')
            self.assertIn(denied.status_code, (403, 404))

    def test_in_memory_fake_storage_and_on_demand_generation(self):
        fake_storage = InMemoryFakeStorage()
        with patch('app.services.marketing_render_image.default_storage', fake_storage):
            rel = render_marketing_image(self.biz_a, self.prod, draft_id=77)
            self.assertTrue(fake_storage.exists(rel))
            self.assertGreater(fake_storage.size(rel), 2048)

        self.client.force_login(self.owner_a)
        res = self.client.post(
            f'/api/businesses/{self.biz_a.pk}/marketing/drafts/generate/',
            data={'product_ids': [self.prod.id], 'kinds': ['image'], 'options': {'note': '10% off'}},
            content_type='application/json',
        )
        self.assertEqual(res.status_code, 202)
        run_due_jobs(limit=5)
        self.assertTrue(m.MarketingDraft.objects.filter(business=self.biz_a, product=self.prod).exists())
