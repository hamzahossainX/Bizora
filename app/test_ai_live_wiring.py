"""Customer AI summary and AI audit trail endpoints."""
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app import models as m
from app.domains.common import create


class AiLiveWiringTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        User = get_user_model()
        cls.user = User.objects.create_user('ai-owner', password='test-password-123')
        cls.stranger = User.objects.create_user('ai-stranger', password='test-password-123')
        cls.business = create(m.Business, name='AI Shop', slug='ai-shop', currency='BDT')
        cls.other = create(m.Business, name='Other', slug='ai-other', currency='BDT')
        m.BusinessMembership.objects.create(business=cls.business, user=cls.user, role='OWNER')
        m.BusinessMembership.objects.create(business=cls.other, user=cls.stranger, role='OWNER')
        cls.customer = create(m.Customer, business=cls.business, display_name='Rahim')
        m.CustomerContact.objects.create(customer=cls.customer, contact_type='EMAIL', value='rahim@example.test',
                                         normalized_value='rahim@example.test')

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def url(self, path, business=None):
        return f'/api/businesses/{(business or self.business).pk}/{path}'

    def test_customer_summary_uses_provider_without_sending_contacts_and_stores_nothing_on_customer(self):
        answered = {'content': '- Repeat buyer', 'model': 'provider-x', 'provider_status': 'ok', 'tokens_used': 9}
        with patch.object(m.Business, 'execute_llm_with_timeout', return_value=answered) as llm:
            res = self.client.post(self.url('ai/summarization/customer/'), {'customer_id': self.customer.pk}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual((res.data['summary'], res.data['model_name']), ('- Repeat buyer', 'provider-x'))
        prompt = llm.call_args.kwargs['prompt']
        self.assertNotIn('rahim@example.test', prompt)
        self.assertNotIn('Rahim', prompt)
        self.customer.refresh_from_db()
        self.assertFalse(m.BusinessFact.objects.exists())
        audit = m.AiConversation.objects.get(conversation_type='CUSTOMER_SUMMARY')
        self.assertEqual(audit.aimessage_set.get(role='ASSISTANT').model, 'provider-x')

    def test_customer_summary_fallback_is_labelled_and_tenant_scoped(self):
        res = self.client.post(self.url('ai/summarization/customer/'), {'customer_id': self.customer.pk}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['model_name'], 'fallback')
        self.assertEqual(self.client.post(self.url('ai/summarization/customer/'), {'customer_id': 'x'}, format='json').status_code, 400)
        self.client.force_authenticate(self.stranger)
        res = self.client.post(self.url('ai/summarization/customer/', self.other), {'customer_id': self.customer.pk}, format='json')
        self.assertEqual(res.status_code, 404)

    def test_audit_trail_lists_interactions_and_reviews_newest_first_without_prompts(self):
        from app.services.ai import record_ai_audit_event
        record_ai_audit_event(self.business, 'SUPPORT_ASSISTANT', 'generate_suggested_reply', 'SECRET PROMPT', 'Draft reply',
                              llm_output={'model': 'provider-x', 'tokens_used': 12, 'provider_status': 'ok'})
        m.DomainAudit.objects.create(business=self.business, actor=self.user, action='ACTION_APPROVED',
                                     entity_type='AiAction', entity_id=5, evidence={'reason': 'Looks right'})
        record_ai_audit_event(self.other, 'SUPPORT_ASSISTANT', 'other', 'p', 'other tenant')
        res = self.client.get(self.url('ai/audit/'))
        self.assertEqual(res.status_code, 200)
        kinds = [e['kind'] for e in res.data['results']]
        self.assertEqual(sorted(kinds), ['AI_INTERACTION', 'HUMAN_REVIEW'])
        interaction = next(e for e in res.data['results'] if e['kind'] == 'AI_INTERACTION')
        self.assertEqual((interaction['model'], interaction['tokens'], interaction['excerpt']), ('provider-x', 12, 'Draft reply'))
        self.assertNotIn('SECRET PROMPT', str(res.data))
        self.assertNotIn('other tenant', str(res.data))
        self.client.force_authenticate(self.stranger)
        self.assertEqual(self.client.get(self.url('ai/audit/')).status_code, 403)
