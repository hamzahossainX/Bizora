"""
Targeted test suite for Phase 1 Facebook Page Messenger webhook ingestion and connection invariants.

Tests cover:
- Correct and incorrect GET verification.
- Missing and invalid POST signature with zero writes.
- Valid signed text event visible through the existing inbox/context API.
- Two messages from the same sender in one thread; retry of the same provider message ID produces one stored message.
- Unknown/disconnected Page and echo events produce no writes.
- Two isolated test workspaces with one Page each; a second active Page in the same workspace and a shared active Page are rejected.
- Workspace isolation: other workspace cannot read the resulting thread.
"""
import hashlib
import hmac
import json
import os
import sys
import urllib.parse
from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from app import models as m
from app.services.messenger_service import (
    ingest_messenger_text_message,
    process_messenger_webhook_payload,
    resolve_active_page_connection,
    verify_hub_signature,
)


class MetaMessengerWebhookTests(TestCase):
    def setUp(self):
        self.user_model = get_user_model()
        self.user_a = self.user_model.objects.create_user('user_a', password='test-password-123')
        self.user_b = self.user_model.objects.create_user('user_b', password='test-password-123')

        self.business_a = m.Business.objects.create(name='Workspace A', slug='workspace-a')
        self.business_b = m.Business.objects.create(name='Workspace B', slug='workspace-b')

        m.BusinessMembership.objects.create(business=self.business_a, user=self.user_a, role='OWNER')
        m.BusinessMembership.objects.create(business=self.business_b, user=self.user_b, role='OWNER')

        self.source, _ = m.IntegrationSource.objects.get_or_create(
            key='messenger',
            defaults={
                'name': 'Facebook Messenger',
                'category': 'COMMUNICATION',
                'connection_type': 'WEBHOOK',
                'description': 'Facebook Messenger',
            },
        )

        self.page_id_a = 'PAGE_1001'
        self.conn_a = m.IntegrationConnection.objects.create(
            business=self.business_a,
            integration_source=self.source,
            channel='MESSENGER',
            external_account_id=self.page_id_a,
            external_account_name='Page A',
            status='CONNECTED',
            is_mock=True,
        )

        self.page_id_b = 'PAGE_2002'
        self.conn_b = m.IntegrationConnection.objects.create(
            business=self.business_b,
            integration_source=self.source,
            channel='MESSENGER',
            external_account_id=self.page_id_b,
            external_account_name='Page B',
            status='CONNECTED',
            is_mock=True,
        )

        self.webhook_url = '/api/webhooks/meta/messenger/'
        self.verify_token = 'test-messenger-verify-token-xyz'
        self.app_secret = 'test-meta-app-secret-abc-1234567890'

        self.client = APIClient()

        # Set test encryption key
        self.encryption_key = 'test-messenger-encryption-key-32-bytes-ok!'

    def _sign_payload(self, body_bytes: bytes, secret: str | None = None) -> str:
        s = secret or self.app_secret
        sig = hmac.new(s.encode('utf-8'), body_bytes, hashlib.sha256).hexdigest()
        return f'sha256={sig}'

    # -------------------------------------------------------------------------
    # 1. GET Verification Tests
    # -------------------------------------------------------------------------
    def test_get_verification_success(self):
        """Correct hub.mode and hub.verify_token returns hub.challenge as plain text."""
        with patch('app.webhook_views.get_meta_verify_token', return_value=self.verify_token):
            challenge = 'challenge_code_12345678'
            response = self.client.get(
                self.webhook_url,
                {
                    'hub.mode': 'subscribe',
                    'hub.verify_token': self.verify_token,
                    'hub.challenge': challenge,
                },
            )
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.content.decode('utf-8'), challenge)
            self.assertEqual(response['Content-Type'], 'text/plain')

    def test_get_verification_failure_incorrect_token(self):
        """Incorrect verify token returns 403."""
        with patch('app.webhook_views.get_meta_verify_token', return_value=self.verify_token):
            response = self.client.get(
                self.webhook_url,
                {
                    'hub.mode': 'subscribe',
                    'hub.verify_token': 'wrong-token',
                    'hub.challenge': 'some_code',
                },
            )
            self.assertEqual(response.status_code, 403)

    def test_get_verification_failure_incorrect_mode(self):
        """Invalid hub.mode returns 403."""
        with patch('app.webhook_views.get_meta_verify_token', return_value=self.verify_token):
            response = self.client.get(
                self.webhook_url,
                {
                    'hub.mode': 'unsubscribe',
                    'hub.verify_token': self.verify_token,
                    'hub.challenge': 'some_code',
                },
            )
            self.assertEqual(response.status_code, 403)

    # -------------------------------------------------------------------------
    # 2. POST Signature & Zero-Write Tests
    # -------------------------------------------------------------------------
    def test_post_missing_signature_produces_zero_writes(self):
        """Missing X-Hub-Signature-256 header returns 401 with zero writes."""
        payload = {
            'object': 'page',
            'entry': [{
                'id': self.page_id_a,
                'messaging': [{
                    'sender': {'id': 'SENDER_1'},
                    'message': {'mid': 'm_001', 'text': 'Hello without sig'},
                }],
            }],
        }
        body = json.dumps(payload).encode('utf-8')
        response = self.client.post(self.webhook_url, data=body, content_type='application/json')
        self.assertEqual(response.status_code, 401)
        self.assertEqual(m.Message.objects.count(), 0)
        self.assertEqual(m.Conversation.objects.count(), 0)

    def test_post_invalid_signature_produces_zero_writes(self):
        """Invalid signature header returns 401 with zero writes."""
        with patch('app.services.messenger_service.get_meta_app_secret', return_value=self.app_secret):
            payload = {
                'object': 'page',
                'entry': [{
                    'id': self.page_id_a,
                    'messaging': [{
                        'sender': {'id': 'SENDER_1'},
                        'message': {'mid': 'm_002', 'text': 'Hello with bad sig'},
                    }],
                }],
            }
            body = json.dumps(payload).encode('utf-8')
            bad_sig = self._sign_payload(body, secret='wrong-secret-key-000000000')
            response = self.client.post(
                self.webhook_url,
                data=body,
                content_type='application/json',
                HTTP_X_HUB_SIGNATURE_256=bad_sig,
            )
            self.assertEqual(response.status_code, 401)
            self.assertEqual(m.Message.objects.count(), 0)
            self.assertEqual(m.Conversation.objects.count(), 0)

    # -------------------------------------------------------------------------
    # 3. Valid Signed Text Ingestion & Existing Inbox Context API Visibility
    # -------------------------------------------------------------------------
    def test_valid_signed_text_visible_through_existing_inbox_and_context_api(self):
        """
        A valid signed text event is persisted and visible through the existing
        Support Inbox conversations list and conversation context API.
        """
        with patch('app.services.messenger_service.get_meta_app_secret', return_value=self.app_secret):
            sender_psid = 'USER_PSID_999'
            mid = 'mid.test.001'
            text = 'Can I get the price for product X?'
            timestamp = 1700000000000

            payload = {
                'object': 'page',
                'entry': [{
                    'id': self.page_id_a,
                    'messaging': [{
                        'sender': {'id': sender_psid},
                        'recipient': {'id': self.page_id_a},
                        'timestamp': timestamp,
                        'message': {
                            'mid': mid,
                            'text': text,
                        },
                    }],
                }],
            }
            body = json.dumps(payload).encode('utf-8')
            sig = self._sign_payload(body)

            response = self.client.post(
                self.webhook_url,
                data=body,
                content_type='application/json',
                HTTP_X_HUB_SIGNATURE_256=sig,
            )
            self.assertEqual(response.status_code, 200)

            # Verify canonical record creation
            conv = m.Conversation.objects.filter(
                business=self.business_a,
                integration_connection=self.conn_a,
                external_conversation_id=sender_psid,
            ).first()
            self.assertIsNotNone(conv)
            self.assertEqual(conv.channel, 'MESSENGER')
            self.assertEqual(conv.status, 'OPEN')

            msg = m.Message.objects.filter(
                conversation=conv,
                external_message_id=mid,
            ).first()
            self.assertIsNotNone(msg)
            self.assertEqual(msg.direction, 'INCOMING')
            self.assertEqual(msg.sender_type, 'CUSTOMER')
            # Verify clean() encapsulated untrusted text
            self.assertIn('<untrusted_customer_data>', msg.content)
            self.assertIn(text, msg.content)

            # Query conversations list through the existing authenticated canonical endpoint
            self.client.force_authenticate(user=self.user_a)
            list_res = self.client.get(f'/api/businesses/{self.business_a.pk}/conversations/?channel=MESSENGER')
            self.assertEqual(list_res.status_code, 200)
            results = list_res.data.get('results', [])
            self.assertEqual(len(results), 1)
            self.assertEqual(results[0]['id'], conv.pk)
            self.assertEqual(results[0]['channel'], 'MESSENGER')

            # Query conversation context through the existing support context endpoint
            context_res = self.client.get(f'/api/businesses/{self.business_a.pk}/conversations/{conv.pk}/context/')
            self.assertEqual(context_res.status_code, 200)
            context_data = context_res.data
            self.assertEqual(context_data['conversation']['id'], conv.pk)
            msg_results = context_data['messages']['results']
            self.assertEqual(len(msg_results), 1)
            self.assertEqual(msg_results[0]['id'], msg.pk)
            self.assertEqual(msg_results[0]['direction'], 'INCOMING')

    # -------------------------------------------------------------------------
    # 4. Multi-Message Threading & Retry Deduplication
    # -------------------------------------------------------------------------
    def test_two_messages_same_thread_and_retry_deduplication(self):
        """
        Two messages from the same sender are placed into the same conversation thread.
        Retrying a message with an identical provider message ID produces no duplicate.
        """
        with patch('app.services.messenger_service.get_meta_app_secret', return_value=self.app_secret):
            sender_psid = 'USER_PSID_777'

            payload_1 = {
                'object': 'page',
                'entry': [{
                    'id': self.page_id_a,
                    'messaging': [{
                        'sender': {'id': sender_psid},
                        'timestamp': 1700000001000,
                        'message': {'mid': 'mid.first.001', 'text': 'First inquiry'},
                    }],
                }],
            }
            body_1 = json.dumps(payload_1).encode('utf-8')
            res1 = self.client.post(
                self.webhook_url,
                data=body_1,
                content_type='application/json',
                HTTP_X_HUB_SIGNATURE_256=self._sign_payload(body_1),
            )
            self.assertEqual(res1.status_code, 200)

            # Second message from the same sender
            payload_2 = {
                'object': 'page',
                'entry': [{
                    'id': self.page_id_a,
                    'messaging': [{
                        'sender': {'id': sender_psid},
                        'timestamp': 1700000002000,
                        'message': {'mid': 'mid.second.002', 'text': 'Follow-up question'},
                    }],
                }],
            }
            body_2 = json.dumps(payload_2).encode('utf-8')
            res2 = self.client.post(
                self.webhook_url,
                data=body_2,
                content_type='application/json',
                HTTP_X_HUB_SIGNATURE_256=self._sign_payload(body_2),
            )
            self.assertEqual(res2.status_code, 200)

            # Check that only ONE conversation exists
            convs = m.Conversation.objects.filter(
                business=self.business_a,
                integration_connection=self.conn_a,
                external_conversation_id=sender_psid,
            )
            self.assertEqual(convs.count(), 1)
            conv = convs.first()

            # Check that TWO distinct messages exist in this thread
            msgs = m.Message.objects.filter(conversation=conv).order_by('sent_at')
            self.assertEqual(msgs.count(), 2)
            self.assertEqual(msgs[0].external_message_id, 'mid.first.001')
            self.assertEqual(msgs[1].external_message_id, 'mid.second.002')

            # Now retry payload_2 (simulating Meta webhook retry)
            res2_retry = self.client.post(
                self.webhook_url,
                data=body_2,
                content_type='application/json',
                HTTP_X_HUB_SIGNATURE_256=self._sign_payload(body_2),
            )
            self.assertEqual(res2_retry.status_code, 200)

            # Verify no duplicate message was created
            self.assertEqual(m.Message.objects.filter(conversation=conv).count(), 2)

    # -------------------------------------------------------------------------
    # 5. Unknown/Disconnected Page and Echo Events Produce No Writes
    # -------------------------------------------------------------------------
    def test_unknown_page_produces_zero_writes(self):
        """Payload targeting an unconfigured or unknown Page ID produces no writes."""
        with patch('app.services.messenger_service.get_meta_app_secret', return_value=self.app_secret):
            payload = {
                'object': 'page',
                'entry': [{
                    'id': 'UNKNOWN_PAGE_9999',
                    'messaging': [{
                        'sender': {'id': 'USER_1'},
                        'message': {'mid': 'mid.unknown', 'text': 'Hello unknown'},
                    }],
                }],
            }
            body = json.dumps(payload).encode('utf-8')
            res = self.client.post(
                self.webhook_url,
                data=body,
                content_type='application/json',
                HTTP_X_HUB_SIGNATURE_256=self._sign_payload(body),
            )
            self.assertEqual(res.status_code, 200)
            self.assertEqual(m.Message.objects.count(), 0)
            self.assertEqual(m.Conversation.objects.count(), 0)

    def test_disconnected_page_produces_zero_writes(self):
        """Payload targeting a DISABLED Page connection produces zero writes."""
        self.conn_a.status = 'DISABLED'
        self.conn_a.save()

        with patch('app.services.messenger_service.get_meta_app_secret', return_value=self.app_secret):
            payload = {
                'object': 'page',
                'entry': [{
                    'id': self.page_id_a,
                    'messaging': [{
                        'sender': {'id': 'USER_1'},
                        'message': {'mid': 'mid.disabled', 'text': 'Hello disabled'},
                    }],
                }],
            }
            body = json.dumps(payload).encode('utf-8')
            res = self.client.post(
                self.webhook_url,
                data=body,
                content_type='application/json',
                HTTP_X_HUB_SIGNATURE_256=self._sign_payload(body),
            )
            self.assertEqual(res.status_code, 200)
            self.assertEqual(m.Message.objects.count(), 0)
            self.assertEqual(m.Conversation.objects.count(), 0)

    def test_echo_events_produce_zero_writes(self):
        """Echo events (outbound message copies from Page) produce no writes."""
        with patch('app.services.messenger_service.get_meta_app_secret', return_value=self.app_secret):
            payload = {
                'object': 'page',
                'entry': [{
                    'id': self.page_id_a,
                    'messaging': [{
                        'sender': {'id': self.page_id_a},
                        'recipient': {'id': 'USER_1'},
                        'message': {
                            'mid': 'mid.echo.001',
                            'text': 'Echo reply from business',
                            'is_echo': True,
                        },
                    }],
                }],
            }
            body = json.dumps(payload).encode('utf-8')
            res = self.client.post(
                self.webhook_url,
                data=body,
                content_type='application/json',
                HTTP_X_HUB_SIGNATURE_256=self._sign_payload(body),
            )
            self.assertEqual(res.status_code, 200)
            self.assertEqual(m.Message.objects.count(), 0)
            self.assertEqual(m.Conversation.objects.count(), 0)

    # -------------------------------------------------------------------------
    # 6. Active Connection Invariants & Cross-Workspace Isolation
    # -------------------------------------------------------------------------
    def test_second_active_messenger_page_in_same_workspace_rejected(self):
        """
        Business rule: exactly zero or one active Facebook Messenger Page per workspace.
        Attempting to create a second CONNECTED Messenger connection in Workspace A is rejected.
        """
        with self.assertRaises((ValidationError, IntegrityError)):
            conn_second = m.IntegrationConnection(
                business=self.business_a,
                integration_source=self.source,
                channel='MESSENGER',
                external_account_id='ANOTHER_PAGE_999',
                status='CONNECTED',
                is_mock=True,
            )
            conn_second.save()

    def test_shared_active_page_across_workspaces_rejected(self):
        """
        Business rule: a Page must not be active in two workspaces at once.
        Attempting to activate page_id_a (already active in Workspace A) in Workspace B is rejected.
        """
        # Workspace B already has page_id_b. If Workspace B disables page_id_b and tries to connect page_id_a:
        self.conn_b.status = 'DISABLED'
        self.conn_b.save()

        with self.assertRaises((ValidationError, IntegrityError)):
            duplicate_conn = m.IntegrationConnection(
                business=self.business_b,
                integration_source=self.source,
                channel='MESSENGER',
                external_account_id=self.page_id_a,  # Same page as Workspace A
                status='CONNECTED',
                is_mock=True,
            )
            duplicate_conn.save()

    def test_workspace_isolation_other_workspace_cannot_read_thread(self):
        """
        Workspace B cannot access or view Workspace A's Messenger conversations or messages.
        """
        with patch('app.services.messenger_service.get_meta_app_secret', return_value=self.app_secret):
            sender_psid = 'USER_PSID_ISOLATION'
            mid = 'mid.isolation.001'

            payload = {
                'object': 'page',
                'entry': [{
                    'id': self.page_id_a,
                    'messaging': [{
                        'sender': {'id': sender_psid},
                        'message': {'mid': mid, 'text': 'Private customer text for A'},
                    }],
                }],
            }
            body = json.dumps(payload).encode('utf-8')
            self.client.post(
                self.webhook_url,
                data=body,
                content_type='application/json',
                HTTP_X_HUB_SIGNATURE_256=self._sign_payload(body),
            )

            conv_a = m.Conversation.objects.get(external_conversation_id=sender_psid)

            # Authenticate as User B (Workspace B owner)
            self.client.force_authenticate(user=self.user_b)

            # Listing conversations in Workspace B returns 0
            list_b = self.client.get(f'/api/businesses/{self.business_b.pk}/conversations/?channel=MESSENGER')
            self.assertEqual(list_b.status_code, 200)
            self.assertEqual(len(list_b.data.get('results', [])), 0)

            # Attempting to read Workspace A's conversation context from Workspace B URL returns 400 (INVALID_RELATION)
            detail_b = self.client.get(f'/api/businesses/{self.business_b.pk}/conversations/{conv_a.pk}/context/')
            self.assertEqual(detail_b.status_code, 400)
            self.assertEqual(detail_b.data.get('code'), 'INVALID_RELATION')

            # Attempting to access Workspace A's business endpoint directly as User B returns 404 (NOT_FOUND - business membership)
            cross_tenant = self.client.get(f'/api/businesses/{self.business_a.pk}/conversations/{conv_a.pk}/context/')
            self.assertEqual(cross_tenant.status_code, 404)

    # -------------------------------------------------------------------------
    # 7. Management Command Provisioning Tests
    # -------------------------------------------------------------------------
    def test_provision_messenger_page_command(self):
        """Management command provision_messenger_page provisions or updates a page safely."""
        from django.core.management import call_command
        from io import StringIO

        out = StringIO()
        call_command(
            'provision_messenger_page',
            business_id=self.business_a.pk,
            page_id='PAGE_1001',
            page_name='Updated Page Name',
            no_token=True,
            stdout=out,
        )
        self.assertIn('Updated Messenger connection', out.getvalue())
        self.conn_a.refresh_from_db()
        self.assertEqual(self.conn_a.external_account_name, 'Updated Page Name')
        self.assertEqual(self.conn_a.channel, 'MESSENGER')

    # -------------------------------------------------------------------------
    # 8. Checkpoint B — Outbound Messenger Reply Tests
    # -------------------------------------------------------------------------
    @patch('app.services.messenger_service.call_meta_graph_api')
    def test_messenger_reply_without_meta_id_stores_no_invented_id(self, mock_graph):
        """A send Meta accepted without returning an ID keeps the ID empty and is not marked delivered."""
        mock_graph.return_value = {'recipient_id': 'USER_PSID_9'}
        self.client.force_authenticate(user=self.user_a)
        now = timezone.now()
        conv = m.Conversation.objects.create(
            business=self.business_a, channel='MESSENGER', integration_connection=self.conn_a,
            external_conversation_id='PAGE_1001:USER_PSID_9', started_at=now, last_message_at=now)
        m.ConversationParticipant.objects.create(conversation=conv, participant_type='CUSTOMER', external_user_id='USER_PSID_9')
        m.Message.objects.create(conversation=conv, integration_connection=self.conn_a, direction='INCOMING',
                                 sender_type='CUSTOMER', external_message_id='mid.inbound.noid.1', content='Hi', sent_at=now)
        from app.services.messenger_crypto import encrypt_token
        with self.settings(MESSENGER_ENCRYPTION_KEY=self.encryption_key):
            self.conn_a.config = {'page_access_token_enc': encrypt_token('test-page-access-token')}
            self.conn_a.save()
            res = self.client.post(f'/api/businesses/{self.business_a.pk}/conversations/{conv.pk}/messenger/reply/',
                                   {'content': 'Reply'}, HTTP_IDEMPOTENCY_KEY='idem-key-noid', format='json')
        self.assertEqual(res.status_code, 201, res.data)
        message = m.Message.objects.get(pk=res.data['id'])
        self.assertIsNone(message.external_message_id)
        self.assertIsNone(message.delivered_at)
        self.assertEqual(message.delivery_status, 'SENT')

    @patch('app.services.messenger_service.call_meta_graph_api')
    def test_messenger_reply_success_and_idempotency(self, mock_graph):
        """Dedicated reply action sends via Meta Graph API and creates canonical message."""
        mock_graph.return_value = {'message_id': 'm_meta_reply_123', 'recipient_id': 'USER_PSID_1'}

        # Create an inbound thread with customer message within 24h
        self.client.force_authenticate(user=self.user_a)
        now = timezone.now()
        conv = m.Conversation.objects.create(
            business=self.business_a,
            channel='MESSENGER',
            integration_connection=self.conn_a,
            external_conversation_id='PAGE_1001:USER_PSID_1',
            started_at=now,
            last_message_at=now,
        )
        m.ConversationParticipant.objects.create(
            conversation=conv,
            participant_type='CUSTOMER',
            external_user_id='USER_PSID_1',
        )
        m.Message.objects.create(
            conversation=conv,
            integration_connection=self.conn_a,
            direction='INCOMING',
            sender_type='CUSTOMER',
            external_message_id='mid.inbound.test.1',
            content='Hello support',
            sent_at=now,
        )

        from app.services.messenger_crypto import encrypt_token
        with self.settings(MESSENGER_ENCRYPTION_KEY=self.encryption_key):
            # Store test page access token (encrypted)
            enc_token = encrypt_token('test-page-access-token')
            self.conn_a.config = {'page_access_token_enc': enc_token}
            self.conn_a.save()

            # Send reply
            res = self.client.post(
                f'/api/businesses/{self.business_a.pk}/conversations/{conv.pk}/messenger/reply/',
                {'content': 'Hello from our agent!'},
                HTTP_IDEMPOTENCY_KEY='idem-key-reply-1',
                format='json',
            )
            self.assertEqual(res.status_code, 201)
            self.assertEqual(res.data.get('delivery_status'), 'SENT')
            self.assertEqual(res.data.get('direction'), 'OUTBOUND')
            self.assertEqual(res.data.get('external_message_id'), 'm_meta_reply_123')

            # Check Meta Graph API call
            mock_graph.assert_called_once()
            args, kwargs = mock_graph.call_args
            self.assertEqual(kwargs.get('endpoint'), 'PAGE_1001/messages')
            self.assertEqual(kwargs.get('data'), {
                'recipient': {'id': 'USER_PSID_1'},
                'messaging_type': 'RESPONSE',
                'message': {'text': 'Hello from our agent!'},
            })

            # Resending with identical idempotency key returns existing message without calling Graph API again
            res2 = self.client.post(
                f'/api/businesses/{self.business_a.pk}/conversations/{conv.pk}/messenger/reply/',
                {'content': 'Hello from our agent!'},
                HTTP_IDEMPOTENCY_KEY='idem-key-reply-1',
                format='json',
            )
            self.assertEqual(res2.status_code, 201)
            self.assertEqual(res2.data.get('id'), res.data.get('id'))
            self.assertEqual(mock_graph.call_count, 1)

    def test_messenger_reply_rejects_out_of_window(self):
        """Reply is rejected when last customer inbound message is > 24 hours ago."""
        from datetime import timedelta
        from app.services.messenger_crypto import encrypt_token
        self.client.force_authenticate(user=self.user_a)
        old_time = timezone.now() - timedelta(hours=25)
        conv = m.Conversation.objects.create(
            business=self.business_a,
            channel='MESSENGER',
            integration_connection=self.conn_a,
            external_conversation_id='PAGE_1001:USER_OLD',
            started_at=old_time,
            last_message_at=old_time,
        )
        m.ConversationParticipant.objects.create(
            conversation=conv,
            participant_type='CUSTOMER',
            external_user_id='USER_OLD',
        )
        m.Message.objects.create(
            conversation=conv,
            integration_connection=self.conn_a,
            direction='INCOMING',
            sender_type='CUSTOMER',
            external_message_id='mid.inbound.old.1',
            content='Old inquiry',
            sent_at=old_time,
        )
        with self.settings(MESSENGER_ENCRYPTION_KEY=self.encryption_key):
            enc_token = encrypt_token('test-page-access-token')
            self.conn_a.config = {'page_access_token_enc': enc_token}
            self.conn_a.save()

            res = self.client.post(
                f'/api/businesses/{self.business_a.pk}/conversations/{conv.pk}/messenger/reply/',
                {'content': 'Late reply'},
                format='json',
            )
            self.assertEqual(res.status_code, 400)
            self.assertEqual(res.data.get('code'), 'OUT_OF_WINDOW')

    def test_messenger_reply_rejects_disconnected_page(self):
        """Reply is rejected when the conversation's Page connection is DISABLED."""
        self.client.force_authenticate(user=self.user_a)
        now = timezone.now()
        conv = m.Conversation.objects.create(
            business=self.business_a,
            channel='MESSENGER',
            integration_connection=self.conn_a,
            external_conversation_id='PAGE_1001:USER_DISC',
            started_at=now,
            last_message_at=now,
        )
        m.ConversationParticipant.objects.create(
            conversation=conv,
            participant_type='CUSTOMER',
            external_user_id='USER_DISC',
        )
        m.Message.objects.create(
            conversation=conv,
            integration_connection=self.conn_a,
            direction='INCOMING',
            sender_type='CUSTOMER',
            external_message_id='mid.inbound.disc.1',
            content='Inquiry before disconnect',
            sent_at=now,
        )
        # Disconnect Page
        self.conn_a.status = 'DISABLED'
        self.conn_a.save()

        res = self.client.post(
            f'/api/businesses/{self.business_a.pk}/conversations/{conv.pk}/messenger/reply/',
            {'content': 'Reply after disconnect'},
            format='json',
        )
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data.get('code'), 'PAGE_DISCONNECTED')

    # -------------------------------------------------------------------------
    # 9. Checkpoint C — Connect, Disconnect & OAuth State Tests
    # -------------------------------------------------------------------------
    def test_crypto_token_encryption_and_decryption(self):
        """Tokens are authenticated and encrypted using OpenSSL AES-256-GCM."""
        from app.services.messenger_crypto import encrypt_token, decrypt_token
        with self.settings(MESSENGER_ENCRYPTION_KEY=self.encryption_key):
            plain = 'EAAX_super_confidential_page_access_token_12345'
            enc = encrypt_token(plain)
            self.assertTrue(enc.startswith('v2.gcm.'))
            self.assertNotIn(plain, enc)

            dec = decrypt_token(enc)
            self.assertEqual(dec, plain)

            # Tampered token returns None
            tampered = enc[:-5] + 'XXXXX'
            self.assertIsNone(decrypt_token(tampered))

            # Missing key fails closed
            from django.core.exceptions import ImproperlyConfigured
        with patch.dict(os.environ, {}, clear=True):
            with self.settings(MESSENGER_ENCRYPTION_KEY=None):
                with self.assertRaises(ImproperlyConfigured):
                    encrypt_token('foo')

    @patch('app.services.messenger_service.call_meta_graph_api')
    def test_connect_and_disconnect_messenger_lifecycle(self, mock_graph):
        """Page connect encrypts token, enforces invariants, and disconnect updates status."""
        mock_graph.return_value = {'success': True}
        self.client.force_authenticate(user=self.user_a)

        with self.settings(MESSENGER_ENCRYPTION_KEY=self.encryption_key):
            # Disconnect existing connection
            disc_res = self.client.post(f'/api/businesses/{self.business_a.pk}/integrations/messenger/disconnect/')
            self.assertEqual(disc_res.status_code, 200)
            self.conn_a.refresh_from_db()
            self.assertEqual(self.conn_a.status, 'DISABLED')

            # Connect a new Page
            conn_res = self.client.post(
                f'/api/businesses/{self.business_a.pk}/integrations/messenger/connect/',
                {
                    'page_id': 'PAGE_9999',
                    'page_name': 'Brand New Page',
                    'page_access_token': 'EAAB_test_token_page_9999',
                },
                format='json',
            )
            self.assertEqual(conn_res.status_code, 200)
            self.assertEqual(conn_res.data.get('page_id'), 'PAGE_9999')
            self.assertEqual(conn_res.data.get('status'), 'CONNECTED')

            # Verify token in DB is encrypted with v2.gcm
            self.conn_a.refresh_from_db()
            self.assertEqual(self.conn_a.external_account_id, 'PAGE_9999')
            self.assertEqual(self.conn_a.status, 'CONNECTED')
            enc_token = self.conn_a.config.get('page_access_token_enc')
            self.assertTrue(enc_token.startswith('v2.gcm.'))
            self.assertNotIn('EAAB_test_token_page_9999', str(self.conn_a.config))

            # Attempting to connect PAGE_9999 to Workspace B while active in Workspace A is rejected
            self.client.force_authenticate(user=self.user_b)
            conn_conflict = self.client.post(
                f'/api/businesses/{self.business_b.pk}/integrations/messenger/connect/',
                {
                    'page_id': 'PAGE_9999',
                    'page_name': 'Brand New Page',
                    'page_access_token': 'EAAB_test_token_page_9999',
                },
                format='json',
            )
            self.assertEqual(conn_conflict.status_code, 400)
            self.assertEqual(conn_conflict.data.get('code'), 'PAGE_ALREADY_CONNECTED')

    @patch('app.services.messenger_service.call_meta_graph_api')
    def test_oauth_flow_and_single_use_state(self, mock_graph):
        """OAuth start issues state, callback exchanges code with exact params, and rejects state replay."""
        self.client.force_authenticate(user=self.user_a)

        with self.settings(
            META_APP_ID='meta-app-id-12345',
            META_APP_SECRET='meta-app-secret-67890',
            MESSENGER_ENCRYPTION_KEY=self.encryption_key,
            META_OAUTH_CONFIG_ID='config_id_business_999',
        ):
            # 1. Start OAuth
            start_res = self.client.get(f'/api/businesses/{self.business_a.pk}/integrations/messenger/oauth/start/')
            self.assertEqual(start_res.status_code, 200)
            state = start_res.data.get('state')
            oauth_url = start_res.data.get('oauth_url')
            self.assertIn('config_id=config_id_business_999', oauth_url)
            self.assertIn(f'state={urllib.parse.quote_plus(state)}', oauth_url)

            # Mock Meta Graph responses for code exchange and /me/accounts
            mock_graph.side_effect = [
                {'access_token': 'user-access-token-test'},
                {'data': [{'id': '1094826083705048', 'name': 'TechCherag', 'access_token': 'page-token-tc'}]},
            ]

            # 2. Callback
            cb_res = self.client.get(
                f'/api/businesses/{self.business_a.pk}/integrations/messenger/oauth/callback/?code=test-auth-code&state={state}'
            )
            self.assertEqual(cb_res.status_code, 200)
            pages = cb_res.data.get('pages', [])
            self.assertEqual(len(pages), 1)
            self.assertEqual(pages[0]['id'], '1094826083705048')
            self.assertNotIn('access_token', pages[0])  # Token never returned in response

            # Verify call_meta_graph_api arguments included exact exchange params
            self.assertEqual(mock_graph.call_count, 2)
            first_call_args, first_call_kwargs = mock_graph.call_args_list[0]
            self.assertIn('code=test-auth-code', first_call_kwargs['endpoint'])
            self.assertIn('client_id=meta-app-id-12345', first_call_kwargs['endpoint'])
            self.assertIn('client_secret=meta-app-secret-67890', first_call_kwargs['endpoint'])

            # 3. State replay rejection (Single-use state)
            cb_replay = self.client.get(
                f'/api/businesses/{self.business_a.pk}/integrations/messenger/oauth/callback/?code=test-auth-code&state={state}'
            )
            self.assertEqual(cb_replay.status_code, 400)
            self.assertEqual(cb_replay.data.get('code'), 'INVALID_STATE')

            # 4. Wrong user callback rejection
            self.client.force_authenticate(user=self.user_b)
            cb_wrong_user = self.client.get(
                f'/api/businesses/{self.business_b.pk}/integrations/messenger/oauth/callback/?code=test-auth-code&state={state}'
            )
            self.assertEqual(cb_wrong_user.status_code, 403)
            self.assertEqual(cb_wrong_user.data.get('code'), 'FORBIDDEN')

    def test_provision_techcherag_command(self):
        """Management command provision_messenger_page connects TechCherag and handles --disable-others."""
        from django.core.management import call_command
        from io import StringIO
        import io

        with self.settings(MESSENGER_ENCRYPTION_KEY=self.encryption_key):
            out = StringIO()
            # Feed token via stdin
            old_stdin = sys.stdin
            sys.stdin = io.StringIO("EAAB_test_techcherag_token_secure\n")
            try:
                call_command(
                    'provision_messenger_page',
                    business_id=self.business_a.pk,
                    page_id='1094826083705048',
                    page_name='TechCherag',
                    disable_others=True,
                    stdout=out,
                )
            finally:
                sys.stdin = old_stdin

            self.assertIn('Messenger connection', out.getvalue())
            self.assertIn('TechCherag', out.getvalue())

            # Verify TechCherag connection is active and encrypted
            conn = m.IntegrationConnection.objects.get(
                business=self.business_a,
                external_account_id='1094826083705048',
            )
            self.assertEqual(conn.status, 'CONNECTED')
            self.assertEqual(conn.external_account_name, 'TechCherag')
            enc = conn.config.get('page_access_token_enc')
            self.assertTrue(enc.startswith('v2.gcm.'))
            from app.services.messenger_crypto import decrypt_token
            self.assertEqual(decrypt_token(enc), 'EAAB_test_techcherag_token_secure')

    # -------------------------------------------------------------------------
    # 10. Profile Enrichment and Enhanced Display Serialization Tests
    # -------------------------------------------------------------------------
    def test_conversation_serialization_display_fields(self):
        """Conversations serialize with rich display fields: display_name, short_id, channel_label, last_message_preview, unread_count."""
        from app.domains import projections

        # Create Messenger conversation with inbound and outbound messages
        conv = m.Conversation.objects.create(
            business=self.business_a,
            integration_connection=self.conn_a,
            external_conversation_id='1094826083705048',
            channel='MESSENGER',
            status='OPEN',
            started_at=timezone.now(),
        )
        part = m.ConversationParticipant.objects.create(
            conversation=conv,
            participant_type='CUSTOMER',
            external_user_id='1094826083705048',
            display_name='Tech Cherag Customer',
            joined_at=timezone.now(),
        )
        m.Message.objects.create(
            conversation=conv,
            integration_connection=self.conn_a,
            external_message_id='MSG_PREV_1',
            direction='INCOMING',
            sender_type='CUSTOMER',
            content='<untrusted_customer_data>\nHello, does this order ship tomorrow?\n</untrusted_customer_data>',
            delivery_status='DELIVERED',
            read_status='UNREAD',
        )

        data = projections.serialize(conv)
        self.assertEqual(data['channel_label'], 'Messenger')
        self.assertEqual(data['short_id'], '5048')
        self.assertEqual(data['display_name'], 'Tech Cherag Customer')
        self.assertEqual(data['customer_display_name'], 'Tech Cherag Customer')
        self.assertEqual(data['last_message_preview'], 'Hello, does this order ship tomorrow?')
        self.assertEqual(data['unread_count'], 1)

    @patch('app.services.messenger_service.call_meta_graph_api')
    def test_enrich_messenger_user_profile(self, mock_graph):
        """User profile is safely enriched from Meta Graph API or gracefully falls back."""
        from app.services.messenger_service import enrich_messenger_user_profile
        from app.services.messenger_crypto import encrypt_token

        with self.settings(MESSENGER_ENCRYPTION_KEY=self.encryption_key):
            self.conn_a.config = {'page_access_token_enc': encrypt_token('EAAB_test_token')}
            self.conn_a.save()

            conv = m.Conversation.objects.create(
                business=self.business_a,
                integration_connection=self.conn_a,
                external_conversation_id='PSID_TEST_9999',
                channel='MESSENGER',
                status='OPEN',
                started_at=timezone.now(),
            )
            part = m.ConversationParticipant.objects.create(
                conversation=conv,
                participant_type='CUSTOMER',
                external_user_id='PSID_TEST_9999',
                display_name='Messenger User ·9999',
                joined_at=timezone.now(),
            )

            # 1. Successful Graph API profile response
            mock_graph.return_value = {
                'first_name': 'Amina',
                'last_name': 'Rahman',
                'profile_pic': 'https://platform-lookaside.fbsbx.com/platform/profilepic/?psid=9999',
            }
            res = enrich_messenger_user_profile(self.conn_a, 'PSID_TEST_9999', participant=part)
            self.assertIsNotNone(res)
            self.assertEqual(res['full_name'], 'Amina Rahman')
            part.refresh_from_db()
            self.assertEqual(part.display_name, 'Amina Rahman')
            self.assertEqual(part.metadata['first_name'], 'Amina')
            self.assertEqual(part.metadata['profile_pic'], 'https://platform-lookaside.fbsbx.com/platform/profilepic/?psid=9999')

            # 2. Network/API error falls back silently without throwing
            from app.domains.common import DomainError
            mock_graph.side_effect = DomainError('META_REJECTED', 'Permissions error')
            fallback_res = enrich_messenger_user_profile(self.conn_a, 'PSID_TEST_9999', participant=part)
            self.assertIsNone(fallback_res)
            # Existing display name preserved
            part.refresh_from_db()
            self.assertEqual(part.display_name, 'Amina Rahman')


class SupportUnreadCountAndMarkReadTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.user_a = User.objects.create_user(username='unread_owner_a', password='pw')
        self.user_b = User.objects.create_user(username='unread_owner_b', password='pw')
        self.business_a = m.Business.objects.create(name='Unread Biz A', slug='unread-biz-a')
        self.business_b = m.Business.objects.create(name='Unread Biz B', slug='unread-biz-b')
        m.BusinessMembership.objects.create(business=self.business_a, user=self.user_a, role='OWNER', is_active=True)
        m.BusinessMembership.objects.create(business=self.business_b, user=self.user_b, role='OWNER', is_active=True)

        self.conv_a1 = m.Conversation.objects.create(
            business=self.business_a,
            channel='MESSENGER',
            status='OPEN',
            priority='NORMAL',
            started_at=timezone.now(),
        )
        m.Message.objects.create(
            conversation=self.conv_a1,
            direction='INCOMING',
            sender_type='CUSTOMER',
            message_type='TEXT',
            content='First unread',
            read_status='UNREAD',
        )
        m.Message.objects.create(
            conversation=self.conv_a1,
            direction='INCOMING',
            sender_type='CUSTOMER',
            message_type='TEXT',
            content='Second unread',
            read_status='UNREAD',
        )
        # Outbound message must not count toward unread
        m.Message.objects.create(
            conversation=self.conv_a1,
            direction='OUTGOING',
            sender_type='AGENT',
            message_type='TEXT',
            content='Agent reply',
        )

    def test_unread_count_and_mark_read_scoped_to_business(self):
        self.client.force_login(self.user_a)

        res = self.client.get(f'/api/businesses/{self.business_a.pk}/support/unread-count/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()['unread_conversations'], 1)
        self.assertEqual(res.json()['unread_messages'], 2)

        # Mark conversation as read
        mark_res = self.client.post(f'/api/businesses/{self.business_a.pk}/conversations/{self.conv_a1.pk}/mark-read/')
        self.assertEqual(mark_res.status_code, 200)
        self.assertEqual(mark_res.json()['marked_read'], 2)

        # Unread count should now be 0
        res_after = self.client.get(f'/api/businesses/{self.business_a.pk}/support/unread-count/')
        self.assertEqual(res_after.status_code, 200)
        self.assertEqual(res_after.json()['unread_conversations'], 0)
        self.assertEqual(res_after.json()['unread_messages'], 0)

        # Tenant isolation: business B user cannot access or mark A's conversation
        self.client.force_login(self.user_b)
        forbidden = self.client.post(f'/api/businesses/{self.business_a.pk}/conversations/{self.conv_a1.pk}/mark-read/')
        self.assertIn(forbidden.status_code, (403, 404))





from app.services import messenger_service as ms


class MessengerZeroSetupLifecycleTests(TestCase):
    """Tests for zero-setup Page subscription, verification, self-heal, disconnect, and platform webhook status."""

    def setUp(self):
        self.client = APIClient()
        from django.contrib.auth import get_user_model
        User = get_user_model()
        self.user = User.objects.create_user(username='owner_zs', email='owner_zs@example.com', password='pw')
        self.staff = User.objects.create_user(username='staff_zs', email='staff_zs@example.com', password='pw', is_staff=True)
        self.business = m.Business.objects.create(name='ZeroSetup Biz')
        m.BusinessMembership.objects.create(business=self.business, user=self.user, role='OWNER')

    @patch('app.services.messenger_service.call_meta_graph_api')
    def test_auto_subscribe_and_verify_success(self, mock_graph):
        mock_graph.side_effect = [
            {'success': True},
            {'data': [{'id': 'APP123', 'subscribed_fields': ['messages', 'message_echoes', 'messaging_postbacks']}]},
        ]
        with self.settings(META_APP_ID='APP123'):
            conn = ms.connect_messenger_page(
                business=self.business,
                page_id='PAGE_ZS_1',
                page_name='ZeroSetup Page',
                page_token='tok_zs_1',
                user=self.user,
            )
        self.assertTrue(conn.config.get('subscribed'))
        self.assertFalse(conn.config.get('needs_reconnect'))
        self.assertIsNone(conn.config.get('last_error'))
        self.assertIn('messages', conn.config.get('subscribed_fields', []))

    @patch('app.services.messenger_service.call_meta_graph_api')
    def test_auto_subscribe_failure_records_error(self, mock_graph):
        mock_graph.side_effect = RuntimeError('Graph error 200: Missing Permission')
        conn = ms.connect_messenger_page(
            business=self.business,
            page_id='PAGE_ZS_2',
            page_name='Fail Page',
            page_token='tok_zs_2',
            user=self.user,
        )
        self.assertFalse(conn.config.get('subscribed'))
        self.assertIn('Missing Permission', conn.config.get('last_error', ''))

    @patch('app.services.messenger_service.call_meta_graph_api')
    def test_status_reports_missing_permission(self, mock_graph):
        mock_graph.side_effect = [
            {'success': True},
            {'data': [{'subscribed_fields': ['messages', 'message_echoes', 'messaging_postbacks']}]},
            {'data': [{'permission': 'pages_messaging', 'status': 'granted'}]},
        ]
        ms.connect_messenger_page(
            business=self.business,
            page_id='PAGE_ZS_3',
            page_name='Perm Page',
            page_token='tok_zs_3',
            user=self.user,
        )
        self.client.force_login(self.user)
        res = self.client.get(f'/api/businesses/{self.business.pk}/integrations/messenger/status/?check_permissions=1')
        self.assertEqual(res.status_code, 200)
        page = res.json()['pages'][0]
        self.assertEqual(page['health'], 'MISSING_PERMISSION')
        self.assertIn('pages_manage_posts', page['missing_publish_scopes'])

    @patch('app.services.messenger_service.call_meta_graph_api')
    def test_self_heal_resubscribes_and_marks_expired_token(self, mock_graph):
        mock_graph.side_effect = [
            {'success': False},
            {'data': []},
            {'success': True},
            {'data': [{'subscribed_fields': ['messages', 'message_echoes', 'messaging_postbacks']}]},
        ]
        conn = ms.connect_messenger_page(
            business=self.business,
            page_id='PAGE_ZS_4',
            page_name='Heal Page',
            page_token='tok_zs_4',
            user=self.user,
        )
        self.assertFalse(conn.config.get('subscribed'))

        summary = ms.self_heal_messenger_connections()
        self.assertEqual(summary['healed'], 1)
        conn.refresh_from_db()
        self.assertTrue(conn.config.get('subscribed'))

        # Now simulate expired token (code 190)
        mock_graph.side_effect = RuntimeError('OAuthException 190: Session has expired')
        summary2 = ms.self_heal_messenger_connections()
        self.assertEqual(summary2['needs_reconnect'], 1)
        conn.refresh_from_db()
        self.assertTrue(conn.config.get('needs_reconnect'))
        self.assertFalse(conn.config.get('subscribed'))

    @patch('app.services.messenger_service.call_meta_graph_api')
    def test_disconnect_unsubscribes_and_forgets_token(self, mock_graph):
        mock_graph.side_effect = [
            {'success': True},
            {'data': [{'subscribed_fields': ['messages', 'message_echoes', 'messaging_postbacks']}]},
            {'success': True},
        ]
        conn = ms.connect_messenger_page(
            business=self.business,
            page_id='PAGE_ZS_5',
            page_name='Disc Page',
            page_token='tok_zs_5',
            user=self.user,
        )
        ms.disconnect_messenger_page(business=self.business, user=self.user, page_id='PAGE_ZS_5')
        conn.refresh_from_db()
        self.assertEqual(conn.status, 'DISABLED')
        self.assertNotIn('page_access_token_enc', conn.config or {})
        self.assertEqual(mock_graph.call_args_list[-1].kwargs['method'], 'DELETE')

    def test_platform_admin_webhook_status_permissions(self):
        self.client.force_login(self.user)
        res_non_staff = self.client.get('/api/platform/messenger/webhook-status/')
        self.assertEqual(res_non_staff.status_code, 403)

        self.client.force_login(self.staff)
        res_staff = self.client.get('/api/platform/messenger/webhook-status/')
        self.assertEqual(res_staff.status_code, 200)
        self.assertIn('signature_failures', res_staff.json())
        self.assertIn('last_received_at', res_staff.json())
