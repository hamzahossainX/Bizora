import tempfile
from decimal import Decimal
from pathlib import Path

import imageio
from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from app import models as m
from app.services.marketing_render_video import render_marketing_video


class AutopilotPhase4Tests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.owner = User.objects.create_user(username='p4_owner', password='pw')
        self.biz = m.Business.objects.create(name='P4 Video Biz', slug='p4-video-biz')
        m.BusinessMembership.objects.create(business=self.biz, user=self.owner, role='OWNER', is_active=True)
        self.prod = m.Product.objects.create(
            business=self.biz,
            sku='P4-VID',
            name='Video Product',
            price=Decimal('2499.00'),
            inventory_quantity=20,
            status='ACTIVE',
        )

    def test_render_video_produces_playable_mp4(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            with override_settings(MEDIA_ROOT=tmpdir):
                rel = render_marketing_video(self.biz, self.prod, draft_id=404)
                abs_path = Path(tmpdir) / rel
                self.assertTrue(abs_path.exists())
                self.assertGreater(abs_path.stat().st_size, 5000)
                reader = imageio.get_reader(str(abs_path), 'ffmpeg')
                meta = reader.get_meta_data()
                reader.close()
                self.assertEqual(tuple(meta['size']), (1080, 1080))
                self.assertGreaterEqual(meta['duration'], 7.5)
