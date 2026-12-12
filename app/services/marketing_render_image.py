"""
Pillow-based 1080x1080 JPEG marketing image renderer.
Outputs into MEDIA_ROOT/marketing/<business_id>/.
"""
from __future__ import annotations

import os
import urllib.request
from io import BytesIO
from pathlib import Path

from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from PIL import Image, ImageDraw, ImageFont

from app.models import Business, Product, ProductImage
from app.services.autopilot_config import get_feature_config, increment_usage


def _load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        str(Path(settings.BASE_DIR) / 'app' / 'assets' / 'fonts' / 'NotoSansBengali-Regular.ttf'),
        '/usr/share/fonts/google-noto/NotoSansBengali-Regular.ttf',
        '/usr/share/fonts/truetype/noto/NotoSansBengali-Regular.ttf',
        '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf',
        '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    ]
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size=size)
            except Exception:
                continue
    return ImageFont.load_default()


def _load_product_photo(product: Product) -> Image.Image | None:
    img_rec = ProductImage.objects.filter(product=product).order_by('id').first()
    url = getattr(img_rec, 'image_url', None) or getattr(product, 'image_url', None)
    if not url:
        return None
    url = str(url).strip()
    try:
        if url.startswith('http://') or url.startswith('https://'):
            req = urllib.request.Request(url, headers={'User-Agent': 'BizoraAutopilot/1.0'})
            with urllib.request.urlopen(req, timeout=5) as resp:
                return Image.open(BytesIO(resp.read())).convert('RGB')
        clean_key = url.lstrip('/')
        if default_storage.exists(clean_key):
            with default_storage.open(clean_key, 'rb') as f:
                return Image.open(BytesIO(f.read())).convert('RGB')
    except Exception:
        return None
    return None


def render_marketing_image(business: Business, product: Product, draft_id: int) -> str:
    """
    Renders a 1080x1080 JPEG for the product and returns the relative path
    under MEDIA_ROOT (e.g. 'marketing/1/draft_12.jpg').
    """
    m_cfg = get_feature_config(business, 'marketing_drafts')
    i_cfg = get_feature_config(business, 'image_posts')

    primary_hex = str(m_cfg.get('brand_primary_color') or '#1877F2')
    bg_hex = str(m_cfg.get('brand_bg_color') or '#F8FAFC')
    cta_text = str(i_cfg.get('cta_text') or 'Order Now')

    canvas = Image.new('RGB', (1080, 1080), color=bg_hex)
    draw = ImageDraw.Draw(canvas)

    # Top brand header bar
    draw.rectangle([(0, 0), (1080, 110)], fill=primary_hex)
    header_font = _load_font(38)
    draw.text((48, 32), str(business.name or 'Bizora Store')[:40], fill='#FFFFFF', font=header_font)

    # Product photo area (center)
    photo = _load_product_photo(product)
    if photo is not None:
        photo.thumbnail((840, 620))
        px = (1080 - photo.width) // 2
        py = 140 + (620 - photo.height) // 2
        canvas.paste(photo, (px, py))
    else:
        draw.rectangle([(120, 160), (960, 740)], fill='#E2E8F0', outline=primary_hex, width=4)
        ph_font = _load_font(40)
        draw.text((340, 420), 'Product Preview', fill='#475569', font=ph_font)

    # Bottom info card
    draw.rectangle([(0, 780), (1080, 1080)], fill='#FFFFFF')
    title_font = _load_font(42)
    price_font = _load_font(44)
    cta_font = _load_font(32)

    draw.text((48, 810), str(product.name or '')[:38], fill='#0F172A', font=title_font)

    # Price badge
    draw.rounded_rectangle([(48, 885), (340, 965)], radius=16, fill=primary_hex)
    draw.text((72, 900), f'BDT {product.price}', fill='#FFFFFF', font=price_font)

    # CTA pill
    draw.rounded_rectangle([(700, 895), (1032, 965)], radius=16, fill='#0F172A')
    draw.text((735, 912), cta_text[:20], fill='#FFFFFF', font=cta_font)

    rel_path = f'marketing/{business.id}/draft_{draft_id}.jpg'
    if default_storage.exists(rel_path):
        default_storage.delete(rel_path)
    buf = BytesIO()
    canvas.save(buf, format='JPEG', quality=90)
    saved_path = default_storage.save(rel_path, ContentFile(buf.getvalue()))

    increment_usage(business, 'images', 1)
    return saved_path
