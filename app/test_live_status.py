"""Live overview/support status blocks are derived from stored records and configuration only."""
from datetime import timedelta
from decimal import Decimal
from unittest import mock

from django.test import TestCase
from django.utils import timezone

from app import models as m
from app.domains import live_status, projections
from app.domains.common import create


class LiveStatusTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.business = create(m.Business, name='Live', slug='live', currency='BDT')
        cls.other = create(m.Business, name='Other', slug='other-live', currency='BDT')
        source = create(m.IntegrationSource, key='live-source', name='Live Source', category='COMMERCE')
        cls.connection = create(m.IntegrationConnection, business=cls.business, integration_source=source, name='Shop')
        cls.customer = create(m.Customer, business=cls.business, display_name='Buyer')

    def session(self, business=None, source='facebook', medium='paid', converted=False, customer=None, started=None):
        business = business or self.business
        visitor = m.WebsiteVisitor.objects.create(business=business, visitor_key=f'v{m.WebsiteVisitor.objects.count()}',
                                                  first_seen_at=timezone.now(), last_seen_at=timezone.now())
        return m.WebsiteSession.objects.create(business=business, visitor=visitor, customer=customer,
                                               traffic_source=source, traffic_medium=medium,
                                               started_at=started or timezone.now(), is_converted=converted)

    def metric(self, key, value, business=None, period_end=None):
        business = business or self.business
        metric, _ = m.BusinessMetric.objects.get_or_create(business=business, key=key, defaults={
            'name': key, 'category': 'SALES', 'value_type': 'DECIMAL', 'unit': 'CURRENCY'})
        end = period_end or timezone.now() + timedelta(days=10)
        return m.MetricSnapshot.objects.create(business=business, metric=metric, value=Decimal(value), period_type='MONTH',
                                               period_start=end - timedelta(days=30), period_end=end,
                                               calculation_rule=key, metadata={}, calculated_at=timezone.now())

    def test_ai_status_reflects_configuration_without_calling_provider(self):
        with mock.patch.dict('os.environ', {'GROQ_API_KEY': '', 'GROQ_API_KEYS': '', 'BIZORA_LLM_URL': ''}), \
                mock.patch('app.services.llm_gateway._call_groq') as call:
            self.assertEqual(live_status.ai_provider_status()['status'], 'UNAVAILABLE')
        with mock.patch.dict('os.environ', {'GROQ_API_KEY': 'test-key', 'GROQ_MODEL': 'm1'}), \
                mock.patch('app.services.llm_gateway._call_groq') as call:
            status = live_status.ai_provider_status()
            overview = projections.overview(self.business)
        self.assertEqual((status['status'], status['provider'], status['model']), ('AVAILABLE', 'groq', 'm1'))
        self.assertTrue(status['requires_human_approval'])
        self.assertEqual(overview['intelligence']['ai_answers']['status'], 'AVAILABLE')
        call.assert_not_called()
        self.assertNotIn('test-key', str(overview))

    def test_kpis_pick_latest_snapshot_per_metric_and_stay_tenant_scoped(self):
        self.metric('bi.metric.revenue_gross.v1', '100.00', period_end=timezone.now() - timedelta(days=20))
        self.metric('bi.metric.revenue_gross.v1', '250.50')
        self.metric('bi.metric.revenue_gross.v1', '999.00', business=self.other)
        self.metric('bi.metric.not_headline.v1', '1.00')
        kpis = live_status.latest_kpis(self.business)
        self.assertEqual(kpis['status'], 'AVAILABLE')
        self.assertEqual([(k['key'], k['value']) for k in kpis['results']], [('bi.metric.revenue_gross', 250.5)])

    def test_attribution_groups_observed_sessions_by_source(self):
        self.session(converted=True, customer=self.customer)
        self.session(converted=False)
        self.session(source='direct', medium='none')
        self.session(source='old', started=timezone.now() - timedelta(days=45))
        self.session(business=self.other, source='other')
        result = live_status.attribution(self.business)
        self.assertEqual(result['status'], 'AVAILABLE')
        self.assertEqual(result['totals'], {'sessions': 3, 'conversions': 1})
        top = result['channels'][0]
        self.assertEqual((top['source'], top['sessions'], top['conversions'], top['conversion_rate']), ('facebook', 2, 1, 0.5))
        self.assertNotIn('old', {c['source'] for c in result['channels']})
        customer = live_status.attribution(self.business, customer_id=self.customer.pk)
        self.assertEqual(customer['totals'], {'sessions': 1, 'conversions': 1})

    def test_attribution_and_freshness_unavailable_without_data(self):
        self.assertEqual(live_status.attribution(self.other)['status'], 'UNAVAILABLE')
        self.assertEqual(live_status.freshness(self.other)['status'], 'UNAVAILABLE')

    def test_freshness_reports_latest_records_and_connections(self):
        self.session()
        result = live_status.freshness(self.business)
        self.assertEqual(result['status'], 'AVAILABLE')
        by_name = {d['resource']: d for d in result['domains']}
        self.assertIsNotNone(by_name['website_sessions']['last_recorded_at'])
        self.assertIsNone(by_name['orders']['last_recorded_at'])
        self.assertEqual([c['id'] for c in result['connections']], [self.connection.pk])

    def test_business_health_flags_serious_issues_and_creates_nothing(self):
        healthy = live_status.business_health(self.business)
        self.assertEqual(healthy['overall'], 'OK')
        m.BusinessIssue.objects.create(business=self.business, issue_type='DELIVERY', subject_entity_type='BUSINESS',
                                       subject_entity_id=self.business.pk, title='Late deliveries', severity='HIGH',
                                       status='OPEN', detected_at=timezone.now())
        before = (m.BusinessIssue.objects.count(), m.BusinessFact.objects.count(), m.AiRecommendation.objects.count())
        health = live_status.business_health(self.business)
        self.assertEqual(health['overall'], 'ATTENTION')
        issues = next(s for s in health['signals'] if s['key'] == 'open_issues')
        self.assertEqual((issues['value'], issues['detail']), (1, {'HIGH': 1}))
        self.assertEqual(before, (m.BusinessIssue.objects.count(), m.BusinessFact.objects.count(), m.AiRecommendation.objects.count()))

    def test_policy_context_lists_active_memory(self):
        self.assertEqual(live_status.policy_context(self.business)['status'], 'UNAVAILABLE')
        m.BusinessMemory.objects.create(business=self.business, memory_type='RETURN_REFUND_POLICY',
                                        content='Returns accepted within 7 days.', is_active=True)
        result = live_status.policy_context(self.business)
        self.assertEqual(result['status'], 'AVAILABLE')
        self.assertIn('7 days', result['policies'][0]['excerpt'])
