from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase

from app import models as m
from app.management.commands.run_jobs import run_due_jobs
from app.services.autopilot_config import update_feature_config
from app.services.order_calls import DialyraVoiceProvider, enqueue_order_confirmation_call


class AutopilotPhase6Tests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.owner = User.objects.create_user(username='p6_owner', password='pw')
        self.biz = m.Business.objects.create(name='P6 Biz', slug='p6-biz')
        m.BusinessMembership.objects.create(business=self.biz, user=self.owner, role='OWNER', is_active=True)
        self.cust = m.Customer.objects.create(business=self.biz, name='Demo Customer')
        self.order = m.Order.objects.create(
            business=self.biz,
            customer=self.cust,
            total_amount=Decimal('1500.00'),
            status='PENDING',
        )

    def test_order_call_hook_respects_feature_flag_and_mock_provider(self):
        # Default OFF
        self.assertIsNone(enqueue_order_confirmation_call(self.biz, self.order))

        # Turn ON -> enqueues and creates mock Call record
        update_feature_config(self.biz, 'order_calls', enabled=True, config={'provider': 'mock'})
        job = enqueue_order_confirmation_call(self.biz, self.order)
        self.assertIsNotNone(job)
        run_due_jobs(limit=5)
        self.assertTrue(m.Call.objects.filter(business=self.biz, status='COMPLETED').exists())

        # Dialyra stub raises NotImplementedError
        with self.assertRaises(NotImplementedError):
            DialyraVoiceProvider().place_confirmation_call(self.biz, self.order, {})
