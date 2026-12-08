from django.core.management.base import BaseCommand, CommandError

from app import models
from app.services import embedding_gateway
from app.services.knowledge_indexing import index_business_knowledge


class Command(BaseCommand):
    help = ('Embed knowledge chunks that have no vector for the configured embedding model '
            '(BIZORA_EMBEDDING_URL / BIZORA_EMBEDDING_MODEL). Without a provider retrieval stays keyword-only.')

    def add_arguments(self, parser):
        target = parser.add_mutually_exclusive_group(required=True)
        target.add_argument('--business-id', type=int)
        target.add_argument('--all', action='store_true')
        parser.add_argument('--limit', type=int, default=2000, help='Maximum chunks per business (default 2000).')

    def handle(self, *args, **options):
        if not embedding_gateway.is_configured():
            raise CommandError('No embedding provider is configured: set BIZORA_EMBEDDING_URL and BIZORA_EMBEDDING_MODEL.')
        businesses = models.Business.objects.all() if options['all'] else models.Business.objects.filter(
            pk=options['business_id'])
        if not businesses.exists():
            raise CommandError('Business not found.')
        for business in businesses.order_by('pk'):
            result = index_business_knowledge(business, limit=max(1, options['limit']))
            self.stdout.write(f"business {business.pk}: {result['embedded']} embedded, {result['pending']} pending "
                              f"({result['model']})")
            if result.get('error'):
                raise CommandError(f"Embedding failed for business {business.pk}: {result['error']}")
