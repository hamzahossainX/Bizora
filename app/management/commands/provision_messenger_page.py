"""
Provision or connect a local Facebook Messenger Page IntegrationConnection for a business.
Only for local/dev use.
"""
import getpass
import sys
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from app import models as m
from app.services.messenger_crypto import encrypt_token


class Command(BaseCommand):
    help = 'Provision or update an active Messenger Page IntegrationConnection for a local business.'

    def add_arguments(self, parser):
        parser.add_argument('--business-id', type=int, required=False, help='Business ID. Defaults to first active business.')
        parser.add_argument('--page-id', type=str, required=True, help='Facebook Page ID (external_account_id).')
        parser.add_argument('--page-name', type=str, default='TechCherag', help='Facebook Page Name.')
        parser.add_argument('--status', type=str, default='CONNECTED', choices=['CONNECTED', 'DISABLED'], help='Connection status.')
        parser.add_argument('--disable-others', action='store_true', help='Safely deactivate any existing active Messenger connections for this business without deleting threads.')
        parser.add_argument('--no-token', action='store_true', help='Skip token prompt (for fake/testing without reply capability).')

    def handle(self, *args, **options):
        business_id = options.get('business_id')
        page_id = options['page_id'].strip()
        page_name = options.get('page_name', '').strip() or 'TechCherag'
        status = options.get('status', 'CONNECTED')
        disable_others = options.get('disable_others', False)
        no_token = options.get('no_token', False)

        if not page_id:
            raise CommandError('Page ID must not be empty.')

        if business_id:
            business = m.Business.objects.filter(pk=business_id).first()
            if not business:
                raise CommandError(f'Business with ID {business_id} does not exist.')
        else:
            business = m.Business.objects.order_by('pk').first()
            if not business:
                raise CommandError('No business found. Please create a business first.')

        # Read Page Access Token securely from stdin or interactive prompt (never from CLI flags or logged)
        token = ""
        if status == 'CONNECTED' and not no_token:
            if not sys.stdin.isatty():
                # Piped from stdin
                token = sys.stdin.readline().strip()
            else:
                try:
                    token = getpass.getpass(f"Enter Facebook Page Access Token for '{page_name}' (ID: {page_id}) [hidden]: ").strip()
                except (EOFError, KeyboardInterrupt):
                    self.stdout.write("\nAborted.")
                    return

        enc_token = encrypt_token(token) if token else None

        with transaction.atomic():
            source, _ = m.IntegrationSource.objects.get_or_create(
                key='messenger',
                defaults={
                    'name': 'Facebook Messenger',
                    'category': 'COMMUNICATION',
                    'connection_type': 'WEBHOOK',
                    'description': 'Facebook Page Messenger incoming messages and conversation sync',
                },
            )

            # Check if this Page is already active in another workspace
            if status == 'CONNECTED':
                existing_page = m.IntegrationConnection.objects.filter(
                    channel='MESSENGER',
                    external_account_id=page_id,
                    status='CONNECTED',
                ).exclude(business=business).first()
                if existing_page:
                    raise CommandError(
                        f'Facebook Page {page_id} is already actively connected to business {existing_page.business_id}.'
                    )

            # Handle existing connections for this business
            existing_conn = m.IntegrationConnection.objects.filter(
                business=business,
                channel='MESSENGER',
            ).first()

            if existing_conn:
                if existing_conn.external_account_id != page_id and existing_conn.status == 'CONNECTED':
                    if disable_others:
                        existing_conn.status = 'DISABLED'
                        existing_conn.save(update_fields=['status'])
                        self.stdout.write(self.style.WARNING(
                            f"Deactivated prior active connection for Page {existing_conn.external_account_id}."
                        ))
                    elif status == 'CONNECTED':
                        raise CommandError(
                            f'Business {business.pk} already has an active Messenger connection (Page {existing_conn.external_account_id}). '
                            'Use --disable-others to safely switch Pages without deleting historical threads.'
                        )

                # Update or reconnect target connection
                existing_conn.external_account_id = page_id
                existing_conn.external_account_name = page_name
                existing_conn.name = f"Messenger ({page_name})"
                existing_conn.status = status
                existing_conn.is_mock = False
                existing_conn.channel = 'MESSENGER'
                cfg = existing_conn.config or {}
                cfg['page_id'] = page_id
                cfg['page_name'] = page_name
                if enc_token:
                    cfg['page_access_token_enc'] = enc_token
                existing_conn.config = cfg
                existing_conn.save()
                conn = existing_conn
                created = False
            else:
                cfg = {
                    'page_id': page_id,
                    'page_name': page_name,
                }
                if enc_token:
                    cfg['page_access_token_enc'] = enc_token

                conn = m.IntegrationConnection.objects.create(
                    business=business,
                    integration_source=source,
                    channel='MESSENGER',
                    name=f'Messenger ({page_name})',
                    external_account_id=page_id,
                    external_account_name=page_name,
                    status=status,
                    is_mock=False,
                    config=cfg,
                )
                created = True

        action = 'Created' if created else 'Updated'
        has_token = "with encrypted token" if enc_token else "without token"
        self.stdout.write(
            self.style.SUCCESS(
                f'{action} Messenger connection {conn.pk} for business "{business.name}" (ID {business.pk}) with Page ID {page_id} ({page_name}) [Status: {status}, {has_token}].'
            )
        )
