"""Grounded assistant: read-only data tools, tool-calling loop, fallbacks, Graph RAG and embeddings.

The provider is always mocked; no test reaches Groq or an embedding service.
"""
import json
import urllib.error
from datetime import timedelta
from decimal import Decimal
from unittest import mock

from django.test import TestCase
from django.utils import timezone

from app import models as m
from app.domains.common import create
from app.services import ai_agent, ai_tools, embedding_gateway, llm_gateway
from app.services.ai_assistant import ask_business_assistant

NO_PROVIDER = {'GROQ_API_KEY': '', 'GROQ_API_KEYS': '', 'BIZORA_LLM_URL': '', 'BIZORA_EMBEDDING_URL': '',
               'BIZORA_EMBEDDING_MODEL': '', 'BIZORA_AI_SHARE_CUSTOMER_NAMES': ''}


def turn(content=None, tool_calls=None, model='groq-test'):
    return {'message': {'role': 'assistant', 'content': content, 'tool_calls': tool_calls or []},
            'model': model, 'prompt_tokens': 10, 'completion_tokens': 5, 'tokens_used': 15}


def call(name, args, call_id='c1'):
    return {'id': call_id, 'type': 'function', 'function': {'name': name, 'arguments': json.dumps(args)}}


class GroundedDataMixin:
    @classmethod
    def setUpTestData(cls):
        now = timezone.now()
        cls.business = create(m.Business, name='Shop', slug='grounded-shop', currency='BDT')
        cls.other = create(m.Business, name='Rival', slug='grounded-rival', currency='BDT')
        cls.customer = create(m.Customer, business=cls.business, display_name='Rahim Uddin')
        m.CustomerContact.objects.create(customer=cls.customer, contact_type='PHONE', value='01711000000',
                                         normalized_value='8801711000000')
        cls.product = create(m.Product, business=cls.business, name='Jamdani Saree', sku='JS-1', price=Decimal('5000'),
                             currency='BDT', status='ACTIVE', inventory_quantity=4)
        cls.cheap = create(m.Product, business=cls.business, name='Tote Bag', sku='TB-1', price=Decimal('300'),
                           currency='BDT', status='ACTIVE', inventory_quantity=50)
        rival_product = create(m.Product, business=cls.other, name='Rival Saree', sku='RS-1', price=Decimal('1'),
                               currency='BDT', status='ACTIVE')

        def order(business, number, status, total, days_ago, items):
            o = create(m.Order, business=business, order_number=number, status=status, currency='BDT',
                       total_amount=Decimal(total), customer=cls.customer if business == cls.business else None,
                       ordered_at=now - timedelta(days=days_ago))
            for product, qty in items:
                m.OrderItem.objects.create(order=o, product=product, product_name=product.name, sku=product.sku,
                                           quantity=qty, unit_price=product.price, total_amount=product.price * qty)
            return o

        cls.order = order(cls.business, 'SHP-0001', 'DELIVERED', '10000', 2, [(cls.product, 2)])
        order(cls.business, 'SHP-0002', 'CONFIRMED', '900', 3, [(cls.cheap, 3)])
        order(cls.business, 'SHP-0003', 'CANCELLED', '5000', 4, [(cls.product, 1)])
        order(cls.business, 'SHP-0004', 'DELIVERED', '300', 40, [(cls.cheap, 1)])
        order(cls.other, 'RIV-0001', 'DELIVERED', '99999', 1, [(rival_product, 9)])


class DataToolTests(GroundedDataMixin, TestCase):
    def run_ok(self, name, args=None, business=None):
        result = ai_tools.run_tool(business or self.business, name, args or {})
        self.assertTrue(result['ok'], result)
        return result['data']

    def test_sales_summary_excludes_cancelled_and_other_tenants(self):
        data = self.run_ok('sales_summary', {'days': 30})
        self.assertEqual(data['revenue'], 10900.0)
        self.assertEqual(data['revenue_eligible_orders'], 2)
        self.assertEqual(data['orders_by_status'], {'DELIVERED': 1, 'CONFIRMED': 1, 'CANCELLED': 1})
        self.assertEqual(data['average_order_value'], 5450.0)
        self.assertEqual(data['previous_window']['revenue'], 300.0)

    def test_calendar_periods_are_month_to_date_and_previous_month(self):
        frozen = timezone.datetime(2026, 12, 9, 6, 0, tzinfo=timezone.get_fixed_timezone(0))
        biz = create(m.Business, name='Cal', slug='grounded-cal', currency='BDT', timezone='Asia/Dhaka')
        for number, when, total in [('C-1', timezone.datetime(2026, 12, 2, 12, 0, tzinfo=timezone.get_fixed_timezone(0)), '100'),
                                    ('C-2', timezone.datetime(2026, 11, 3, 12, 0, tzinfo=timezone.get_fixed_timezone(0)), '40'),
                                    ('C-3', timezone.datetime(2026, 11, 20, 12, 0, tzinfo=timezone.get_fixed_timezone(0)), '60')]:
            create(m.Order, business=biz, order_number=number, status='DELIVERED', currency='BDT',
                   total_amount=Decimal(total), ordered_at=when)
        with mock.patch('django.utils.timezone.now', return_value=frozen):
            this_month = self.run_ok('sales_summary', {'period': 'this_month'}, business=biz)
            last_month = self.run_ok('sales_summary', {'period': 'last_month'}, business=biz)
        self.assertEqual((this_month['revenue'], this_month['previous_window']['revenue']), (100.0, 40.0))
        self.assertTrue(this_month['from'].startswith('2026-12-01T00:00:00+06:00'))
        self.assertEqual(last_month['revenue'], 100.0)
        self.assertFalse(ai_tools.run_tool(biz, 'sales_summary', {'period': 'this_month', 'days': 5})['ok'])

    def test_top_products_ranks_units_and_revenue(self):
        by_units = self.run_ok('top_products', {'days': 30, 'rank_by': 'units'})['products']
        self.assertEqual([p['name'] for p in by_units], ['Tote Bag', 'Jamdani Saree'])
        by_revenue = self.run_ok('top_products', {'days': 30, 'rank_by': 'revenue'})['products']
        self.assertEqual(by_revenue[0], {'product_id': self.product.pk, 'name': 'Jamdani Saree', 'units': 2,
                                         'revenue': 10000.0, 'orders': 1})
        self.assertNotIn('Rival Saree', json.dumps(by_units))

    def test_product_lookup_reports_buyers_and_order_sources(self):
        visitor = m.WebsiteVisitor.objects.create(business=self.business, visitor_key='v-buy',
                                                  first_seen_at=timezone.now(), last_seen_at=timezone.now())
        session = m.WebsiteSession.objects.create(business=self.business, visitor=visitor, traffic_source='facebook',
                                                  traffic_medium='paid', started_at=timezone.now(), is_converted=True)
        m.WebsiteEvent.objects.create(session=session, visitor=visitor, order=self.order, event_type='PURCHASE',
                                      occurred_at=timezone.now())
        with mock.patch.dict('os.environ', NO_PROVIDER):
            match = self.run_ok('product_lookup', {'query': 'Jamdani'})['matches'][0]
        self.assertEqual(match['last_90_days_buyers']['distinct_buyers'], 1)
        self.assertEqual(match['last_90_days_buyers']['top_buyers'][0]['customer'], f'Customer #{self.customer.pk}')
        self.assertEqual(match['last_90_days_order_sources']['website_traffic_source'], {'facebook/paid': 1})
        self.assertNotIn('Rahim', json.dumps(match))

    def test_product_and_order_lookup_are_tenant_scoped(self):
        self.assertEqual(self.run_ok('product_lookup', {'query': 'saree'})['matches'][0]['name'], 'Jamdani Saree')
        self.assertEqual(self.run_ok('product_lookup', {'query': 'Rival'})['matches'], [])
        self.assertTrue(self.run_ok('order_lookup', {'order_number': 'shp-0001'})['found'])
        self.assertFalse(self.run_ok('order_lookup', {'order_number': 'RIV-0001'})['found'])

    def test_customer_lookup_never_returns_contacts_or_names_by_default(self):
        with mock.patch.dict('os.environ', NO_PROVIDER):
            data = self.run_ok('customer_lookup', {'query': '01711000000'})
        text = json.dumps(data)
        self.assertEqual(data['matches'][0]['customer'], f'Customer #{self.customer.pk}')
        self.assertEqual(data['matches'][0]['lifetime_value'], 11200.0)
        for secret in ('01711000000', '8801711000000', 'Rahim'):
            self.assertNotIn(secret, text)
        with mock.patch.dict('os.environ', {'BIZORA_AI_SHARE_CUSTOMER_NAMES': 'true'}):
            self.assertIn('Rahim', self.run_ok('customer_lookup', {'customer_id': self.customer.pk})['matches'][0]['customer'])

    def test_invalid_arguments_and_unknown_tools_are_contained(self):
        for name, args in [('sales_summary', {'days': 0}), ('sales_summary', {'days': 'x'}),
                           ('top_products', {'rank_by': 'drop table'}), ('top_products', {'extra': 1}),
                           ('product_lookup', {}), ('delete_everything', {})]:
            result = ai_tools.run_tool(self.business, name, args)
            self.assertFalse(result['ok'], name)
        self.assertFalse(ai_tools.run_tool(self.business, 'sales_summary', ['not', 'a', 'dict'])['ok'])

    def test_tool_failure_is_reported_without_internals(self):
        with mock.patch.object(ai_tools, 'TOOLS', {**ai_tools.TOOLS, 'boom': ai_tools.Tool(
                'boom', 'x', {'type': 'object', 'properties': {}}, lambda b, a: 1 / 0)}):
            result = ai_tools.run_tool(self.business, 'boom', {})
        self.assertEqual(result, {'ok': False, 'error': 'The data could not be retrieved.'})

    def test_every_tool_runs_and_schemas_are_valid(self):
        for schema in ai_tools.tool_schemas():
            self.assertEqual(schema['type'], 'function')
            self.assertEqual(schema['function']['parameters']['type'], 'object')
        defaults = {'product_lookup': {'query': 'saree'}, 'customer_lookup': {'customer_id': self.customer.pk},
                    'order_lookup': {'order_number': 'SHP-0001'}, 'search_knowledge': {'query': 'refund'},
                    'explore_relationships': {'entity_type': 'ORDER', 'reference': 'SHP-0001'}}
        for name in ai_tools.TOOLS:
            with self.subTest(name):
                self.run_ok(name, defaults.get(name, {}))

    def test_serialized_results_are_bounded(self):
        text = ai_tools.serialize_result({'data': 'x' * (ai_tools.MAX_RESULT_CHARS * 2)})
        self.assertLessEqual(len(text), ai_tools.MAX_RESULT_CHARS + 20)


class KnowledgeAndGraphTests(GroundedDataMixin, TestCase):
    def test_knowledge_search_finds_policies_and_chunks_keyword_only_without_provider(self):
        m.BusinessMemory.objects.create(business=self.business, memory_type='REFUND_POLICY',
                                        content='Refunds are accepted within 7 days of delivery.', is_active=True)
        m.BusinessMemory.objects.create(business=self.other, memory_type='REFUND_POLICY',
                                        content='Rival refunds within 90 days.', is_active=True)
        source = m.KnowledgeSource.objects.create(business=self.business, name='FAQ', source_type='MANUAL',
                                                  knowledge_type='FAQ', status='ACTIVE')
        doc = m.KnowledgeDocument.objects.create(business=self.business, knowledge_source=source, title='Delivery FAQ', document_type='FAQ',
                                                 content='x', status='READY', version=1)
        m.KnowledgeChunk.objects.create(business=self.business, knowledge_document=doc, chunk_index=0,
                                        content='Delivery inside Dhaka takes two days.', metadata={})
        with mock.patch.dict('os.environ', NO_PROVIDER):
            refund = ai_tools.run_tool(self.business, 'search_knowledge', {'query': 'refund policy'})['data']
            delivery = ai_tools.run_tool(self.business, 'search_knowledge', {'query': 'delivery Dhaka'})['data']
        self.assertEqual(refund['retrieval'], 'keyword')
        self.assertIn('7 days', refund['results'][0]['excerpt'])
        self.assertNotIn('90 days', json.dumps(refund))
        self.assertIn('chunk:', json.dumps(delivery))

    def test_graph_exploration_reports_missing_graph_then_masks_customers(self):
        from app.business_graph.sync import rebuild_business_graph
        from app.business_intelligence.relationships import rebuild_relationships

        with mock.patch.dict('os.environ', NO_PROVIDER):
            before = ai_tools.run_tool(self.business, 'explore_relationships',
                                       {'entity_type': 'ORDER', 'reference': 'SHP-0001'})['data']
            self.assertEqual(before['graph_status'], 'NOT_IN_GRAPH')
            rebuild_relationships(business_id=self.business.pk)
            rebuild_business_graph(business_id=self.business.pk)
            after = ai_tools.run_tool(self.business, 'explore_relationships',
                                      {'entity_type': 'ORDER', 'reference': 'SHP-0001'})['data']
        self.assertEqual(after['graph_status'], 'AVAILABLE')
        text = json.dumps(after)
        self.assertIn('CONTAINS_PRODUCT', text)
        self.assertIn(f'Customer #{self.customer.pk}', text)
        self.assertNotIn('Rahim', text)
        self.assertNotIn('Rival', text)
        missing = ai_tools.run_tool(self.business, 'explore_relationships',
                                    {'entity_type': 'ORDER', 'reference': 'RIV-0001'})['data']
        self.assertFalse(missing['found'])


class EmbeddingGatewayTests(TestCase):
    CONFIG = {'BIZORA_EMBEDDING_URL': 'https://embed.example/v1/embeddings', 'BIZORA_EMBEDDING_MODEL': 'emb-1',
              'BIZORA_EMBEDDING_API_KEY': 'k', 'BIZORA_EMBEDDING_DIMENSIONS': '3'}

    def test_unconfigured_provider_raises_instead_of_faking(self):
        with mock.patch.dict('os.environ', NO_PROVIDER):
            self.assertFalse(embedding_gateway.is_configured())
            with self.assertRaises(embedding_gateway.EmbeddingUnavailable):
                embedding_gateway.embed_texts(['hello'])

    def test_vectors_are_ordered_and_validated(self):
        payload = {'data': [{'index': 1, 'embedding': [0, 0, 1]}, {'index': 0, 'embedding': [1, 0, 0]}]}
        with mock.patch.dict('os.environ', self.CONFIG), \
                mock.patch.object(embedding_gateway, '_post', return_value=payload) as post:
            self.assertEqual(embedding_gateway.embed_texts(['a', 'b']), [[1.0, 0.0, 0.0], [0.0, 0.0, 1.0]])
        self.assertEqual(post.call_args.args[1], ['a', 'b'])
        for bad in ({'data': [{'embedding': [1, 2]}]}, {'data': [{'embedding': [1, float('nan'), 2]}]}, {'data': []}):
            with mock.patch.dict('os.environ', self.CONFIG), \
                    mock.patch.object(embedding_gateway, '_post', return_value=bad), \
                    self.assertRaises(embedding_gateway.EmbeddingUnavailable):
                embedding_gateway.embed_texts(['a'])


class AgentTests(GroundedDataMixin, TestCase):
    def setUp(self):
        patcher = mock.patch.dict('os.environ', {**NO_PROVIDER, 'GROQ_API_KEY': 'test-key'})
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_tool_loop_executes_tools_and_cites_sources(self):
        replies = [turn(tool_calls=[call('sales_summary', {'days': 30})]), turn('Revenue was 10,900 BDT [S1].')]
        with mock.patch.object(llm_gateway, 'chat_with_tools', side_effect=replies) as chat:
            result = ai_agent.answer_question(self.business, 'ei mase sale koto?')
        self.assertEqual((result.mode, result.model, result.rounds), ('tool_calling', 'groq-test', 2))
        self.assertEqual([(s['id'], s['tool'], s['ok']) for s in result.sources], [('S1', 'sales_summary', True)])
        self.assertEqual(result.tokens_used, 30)
        tool_message = chat.call_args_list[1].kwargs['messages'][-1]
        self.assertEqual(tool_message['role'], 'tool')
        self.assertIn('"revenue": 10900.0', tool_message['content'])
        self.assertIn('"source_id": "S1"', tool_message['content'])

    def test_tool_loop_is_bounded_and_forces_a_final_answer(self):
        endless = [turn(tool_calls=[call('business_overview', {}, f'c{i}')]) for i in range(ai_agent.MAX_ROUNDS)]
        with mock.patch.object(llm_gateway, 'chat_with_tools', side_effect=[*endless, turn('Done [S1].')]) as chat:
            result = ai_agent.answer_question(self.business, 'loop forever')
        self.assertEqual(chat.call_count, ai_agent.MAX_ROUNDS + 1)
        self.assertEqual(chat.call_args.kwargs['tool_choice'], 'none')
        self.assertEqual(len(result.sources), ai_agent.MAX_ROUNDS)

    def test_bad_tool_arguments_are_returned_to_the_model_not_raised(self):
        bad = {'id': 'c1', 'type': 'function', 'function': {'name': 'sales_summary', 'arguments': '{not json'}}
        with mock.patch.object(llm_gateway, 'chat_with_tools', side_effect=[turn(tool_calls=[bad]), turn('Sorry.')]) as chat:
            result = ai_agent.answer_question(self.business, 'sales?')
        self.assertEqual(result.content, 'Sorry.')
        self.assertIn('not valid JSON', chat.call_args.kwargs['messages'][-1]['content'])

    def test_rejected_tool_turn_falls_back_to_pre_retrieval(self):
        with mock.patch.object(llm_gateway, 'chat_with_tools', side_effect=llm_gateway.ProviderToolError('bad')), \
                mock.patch.object(type(self.business), 'execute_llm_with_timeout',
                                  return_value={'content': 'Sales were 10,900 BDT [S3].', 'model': 'groq-test',
                                                'provider_status': 'ok', 'tokens_used': 20}) as llm:
            result = ai_agent.answer_question(self.business, 'Order SHP-0001 er sale koto?')
        self.assertEqual(result.mode, 'pre_retrieval')
        tools = [s['tool'] for s in result.sources]
        self.assertIn('sales_summary', tools)
        self.assertIn('order_lookup', tools)
        prompt = llm.call_args.kwargs['prompt']
        self.assertIn('<data>', prompt)
        self.assertIn('SHP-0001', prompt)

    def test_reply_script_follows_the_question(self):
        self.assertIn('Bangla script', ai_agent.reply_script_rule('এই মাসে বিক্রি কত?'))
        self.assertIn('Banglish', ai_agent.reply_script_rule('ei mase sale koto?'))
        self.assertIn('[S1]', ai_agent.system_prompt(self.business, 'sales?'))

    def test_rate_limit_returns_honest_message(self):
        with mock.patch.object(llm_gateway, 'chat_with_tools', side_effect=llm_gateway.ProviderRateLimited(5)):
            result = ai_agent.answer_question(self.business, 'sales?')
        self.assertEqual((result.mode, result.provider_status), ('fallback', 'rate_limited'))
        self.assertIn('5 seconds', result.content)

    def test_without_any_provider_no_answer_is_invented(self):
        with mock.patch.dict('os.environ', NO_PROVIDER), \
                mock.patch.object(llm_gateway, 'chat_with_tools') as chat:
            result = ai_agent.answer_question(self.business, 'sales?')
        chat.assert_not_called()
        self.assertEqual((result.mode, result.model), ('fallback', 'fallback'))
        self.assertTrue(result.sources)

    def test_assistant_persists_sources_and_history(self):
        replies = [turn(tool_calls=[call('top_products', {'days': 30})]), turn('Tote Bag [S1].'), turn('Follow-up.')]
        with mock.patch.object(llm_gateway, 'chat_with_tools', side_effect=replies) as chat:
            first = ask_business_assistant(business=self.business, user_query='best product?')
            ask_business_assistant(business=self.business, user_query='and why?', conversation_id=first['conversation_id'])
        self.assertEqual(first['mode'], 'tool_calling')
        self.assertEqual(first['sources'][0]['tool'], 'top_products')
        msg = m.AiMessage.objects.get(pk=first['message_id'])
        self.assertEqual(msg.model, 'groq-test')
        self.assertEqual(msg.context_reference['sources'][0]['tool'], 'top_products')
        self.assertEqual(msg.response_metadata['tools'], ['top_products'])
        history = chat.call_args.kwargs['messages']
        self.assertEqual([h['role'] for h in history[1:]], ['user', 'assistant', 'user'])
        self.assertEqual(history[2]['content'], 'Tote Bag [S1].')


class GatewayToolCallingTests(TestCase):
    def http_error(self, code, headers=None, body=b'{}'):
        import io
        return urllib.error.HTTPError('https://x', code, 'err', headers or {}, io.BytesIO(body))

    def test_rate_limit_waits_once_for_short_retry_after(self):
        ok = mock.MagicMock()
        ok.__enter__.return_value.read.return_value = json.dumps(
            {'model': 'm', 'choices': [{'message': {'content': 'hi'}}], 'usage': {'total_tokens': 3}}).encode()
        with mock.patch.dict('os.environ', {'GROQ_API_KEY': 'k', 'GROQ_API_KEYS': ''}), \
                mock.patch('urllib.request.urlopen', side_effect=[self.http_error(429, {'retry-after': '1'}), ok]), \
                mock.patch('time.sleep') as sleep:
            result = llm_gateway.chat_with_tools(messages=[], tools=[], timeout_seconds=5)
        sleep.assert_called_once_with(1)
        self.assertEqual(result['message']['content'], 'hi')

    def test_rate_limit_retries_are_bounded_in_total(self):
        errors = [self.http_error(429, {'retry-after': '3'}) for _ in range(5)]
        with mock.patch.dict('os.environ', {'GROQ_API_KEY': 'k', 'GROQ_API_KEYS': ''}), \
                mock.patch('urllib.request.urlopen', side_effect=errors), mock.patch('time.sleep') as sleep, \
                self.assertRaises(llm_gateway.ProviderRateLimited):
            llm_gateway.chat_with_tools(messages=[], tools=[], timeout_seconds=5)
        self.assertEqual(sleep.call_count, 2)  # 3s + 3s; a third wait would exceed the 8s budget

    def test_long_rate_limit_raises_rate_limited(self):
        with mock.patch.dict('os.environ', {'GROQ_API_KEY': 'k', 'GROQ_API_KEYS': ''}), \
                mock.patch('urllib.request.urlopen', side_effect=self.http_error(429, {'retry-after': '60'})), \
                self.assertRaises(llm_gateway.ProviderRateLimited) as ctx:
            llm_gateway.chat_with_tools(messages=[], tools=[], timeout_seconds=5)
        self.assertEqual(ctx.exception.retry_after, 60)

    def test_bad_request_is_a_tool_error(self):
        body = json.dumps({'error': {'code': 'tool_use_failed'}}).encode()
        with mock.patch.dict('os.environ', {'GROQ_API_KEY': 'k', 'GROQ_API_KEYS': ''}), \
                mock.patch('urllib.request.urlopen', side_effect=self.http_error(400, body=body)), \
                self.assertRaises(llm_gateway.ProviderToolError) as ctx:
            llm_gateway.chat_with_tools(messages=[], tools=[], timeout_seconds=5)
        self.assertIn('tool_use_failed', str(ctx.exception))


class KnowledgeIndexingTests(GroundedDataMixin, TestCase):
    def test_index_embeds_only_missing_chunks_and_hybrid_search_uses_them(self):
        from app.services.knowledge_indexing import index_business_knowledge

        source = m.KnowledgeSource.objects.create(business=self.business, name='FAQ', source_type='MANUAL',
                                                  knowledge_type='FAQ', status='ACTIVE')
        doc = m.KnowledgeDocument.objects.create(business=self.business, knowledge_source=source, title='Care',
                                                 document_type='FAQ', content='x', status='READY', version=1)
        for i, text in enumerate(['Wash silk gently by hand.', 'Cash on delivery is available.']):
            m.KnowledgeChunk.objects.create(business=self.business, knowledge_document=doc, chunk_index=i,
                                            content=text, metadata={})
        config = {**EmbeddingGatewayTests.CONFIG}
        with mock.patch.dict('os.environ', config), \
                mock.patch.object(embedding_gateway, 'embed_texts', side_effect=lambda texts, **k: [
                    [1.0, 0.0, 0.0] if 'silk' in t.lower() else [0.0, 1.0, 0.0] for t in texts]) as embed:
            first = index_business_knowledge(self.business)
            second = index_business_knowledge(self.business)
            found = ai_tools.run_tool(self.business, 'search_knowledge', {'query': 'silk'})['data']
        self.assertEqual((first['embedded'], first['pending']), (2, 0))
        self.assertEqual(second['embedded'], 0)
        self.assertEqual(m.KnowledgeEmbedding.objects.filter(model='emb-1').count(), 2)
        self.assertEqual(found['retrieval'], 'hybrid')
        self.assertIn('silk', found['results'][0]['excerpt'].lower())
        self.assertEqual(embed.call_count, 2)  # one indexing batch + one query embedding

    def test_index_command_refuses_without_provider(self):
        from django.core.management import CommandError, call_command

        with mock.patch.dict('os.environ', NO_PROVIDER), self.assertRaises(CommandError):
            call_command('index_knowledge', '--business-id', str(self.business.pk))


class IntelligenceGraphRefreshTests(GroundedDataMixin, TestCase):
    def test_run_intelligence_refreshes_the_graph(self):
        from io import StringIO

        from django.core.management import call_command

        out = StringIO()
        try:
            call_command('run_intelligence', '--business-id', str(self.business.pk), stdout=out, stderr=StringIO())
        except Exception:  # metric steps may skip/fail on this minimal fixture; the graph step runs first
            pass
        self.assertIn('graph:', out.getvalue())
        self.assertTrue(m.GraphEdge.objects.filter(business=self.business, relationship_type='CONTAINS_PRODUCT').exists())
        self.assertFalse(m.GraphNode.objects.filter(business=self.other).exists())
