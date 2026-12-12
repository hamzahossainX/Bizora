from decimal import Decimal

from django.core.management.base import BaseCommand

from app.models import Business, Product

DEMO_PRODUCTS = [
    ('AP-001', 'Heritage Jamdani Saree', Decimal('4500.00'), 42, 'Apparel'),
    ('AP-002', 'Dhaka Muslin Kurta', Decimal('1990.00'), 28, 'Apparel'),
    ('AP-003', 'Handcrafted Leather Tote', Decimal('3200.00'), 15, 'Accessories'),
    ('AP-004', 'Organic Sundarbans Honey 500g', Decimal('750.00'), 65, 'Food'),
    ('AP-005', 'Sylhet Green Tea Reserve', Decimal('480.00'), 50, 'Beverages'),
    ('AP-006', 'Brass Nakshi Lamp', Decimal('2650.00'), 12, 'Home Decor'),
    ('AP-007', 'Cotton Block-Print Panjabi', Decimal('1650.00'), 35, 'Apparel'),
    ('AP-008', 'Clay Terracotta Tea Set', Decimal('1200.00'), 18, 'Home Decor'),
]


class Command(BaseCommand):
    help = 'Seed 8 demo products for Marketing Autopilot scoring.'

    def add_arguments(self, parser):
        parser.add_argument('--business', type=int, default=1, help='Business ID')
        parser.add_argument('--force', action='store_true', help='Update existing SKUs')

    def handle(self, *args, **options):
        biz = Business.objects.get(pk=options['business'])
        created = 0
        for sku, name, price, stock, cat in DEMO_PRODUCTS:
            obj, was_created = Product.objects.get_or_create(
                business=biz,
                sku=sku,
                defaults={
                    'name': name,
                    'price': price,
                    'inventory_quantity': stock,
                    'category': cat,
                    'status': 'ACTIVE',
                    'description': f'Authentic {name} from {biz.name}.',
                },
            )
            if was_created:
                created += 1
            elif options['force']:
                obj.name = name
                obj.price = price
                obj.inventory_quantity = stock
                obj.status = 'ACTIVE'
                obj.save()
        self.stdout.write(f'Seeded {created} new demo product(s) for business {biz.id}.')
