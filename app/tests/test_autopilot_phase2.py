import tempfile
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from PIL import Image

from app import models as m
from app.management.commands.run_jobs import run_due_jobs
from app.services.marketing_caption import generate_product_caption
from app.services.marketing_render_image import render_marketing_image
from app.services.marketing_scoring import score_products_for_business


class AutopilotPhase2Tests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.owner = User.objects.create_user(username='p2_owner', password='pw')
        self.biz = m.Business.objects.create(name='Phase2 Biz', slug='phase2-biz')
        m.BusinessMembership.objects.create(business=self.biz, user=self.owner, role='OWNER', is_active=True)

        self.p_dead = m.Product.objects.create(
            business=self.biz,
            sku='SKU-DEAD',
            name='Heritage Jamdani',
            price=Decimal('4500.00'),
            cost_price=Decimal('2500.00'),
            stock_quantity=40,
            is_active=True,
        )
        self.p_low = m.Product.objects.create(
            business=self.biz,
            sku='SKU-LOW',
            name='Basic Scarf',
            price=Decimal('500.00'),
            cost_price=Decimal('400.00'),
            stock_quantity=2,
            is_active=True,
        )

    def test_scoring_ranks_dead_stock_with_margin_higher(self):
        scored = score_products_for_business(self.biz, limit=5)
        self.assertEqual(len(scored), 2)
        self.assertEqual(scored[0]['product'].id, self.p_dead.id)
        self.assertTrue(any('High stock' in r for r in scored[0]['reasons']))

    @patch('app.services.marketing_caption.execute_llm')
    def test_caption_sends_no_pii_and_enforces_db_price(self, mock_ai):
        mock_ai.return_value = {
            'provider_status': 'ok',
            'model': 'openai/gpt-oss-20b',
            'caption': 'Buy {PRODUCT_NAME} now for {PRICE}!',
        }
        res = generate_product_caption(self.biz, self.p_dead, ['High stock'])
        self.assertIn('Heritage Jamdani', res['caption'])
        self.assertIn('4500.00', res['caption'])
        # Assert no customer PII in outgoing prompt
        sent_prompt = mock_ai.call_args.kwargs.get('prompt', '')
        self.assertNotIn('@', sent_prompt)
        self.assertNotIn('+880', sent_prompt)

    def test_render_image_creates_1080x1080_jpeg_and_job_pipeline(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            with override_settings(MEDIA_ROOT=tmpdir):
                rel = render_marketing_image(self.biz, self.p_dead, draft_id=99)
                abs_path = Path(tmpdir) / rel
                self.assertTrue(abs_path.exists())
                with Image.open(abs_path) as im:
                    self.assertEqual(im.size, (1080, 1080))
                    self.assertEqual(im.format, 'JPEG')

                self.client.force_login(self.owner)
                gen = self.client.post(
                    f'/api/businesses/{self.biz.pk}/marketing/drafts/generate/',
                    data={'count': 1},
                    content_type='application/json',
                )
                self.assertEqual(gen.status_code, 202)
                run_due_jobs(limit=10)
                self.assertTrue(m.MarketingDraft.objects.filter(business=self.biz, status='draft').exists())
