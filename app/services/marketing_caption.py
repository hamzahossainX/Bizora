"""
Caption generation service for Marketing Autopilot.
Sends ONLY product catalog fields and aggregate counts to Groq; NEVER customer PII.
Re-inserts authoritative DB product name and price after generation.
"""
from __future__ import annotations

from typing import Any

from app.models import Business, Product
from app.services.autopilot_config import get_feature_config, increment_usage
from app.services.llm_gateway import execute_llm

PROMPT_VERSION = 'autopilot-caption-v1'


def _fallback_caption(product: Product, language: str, reasons: list[str]) -> str:
    price_str = f'৳{product.price}'
    if language == 'en':
        return (
            f'✨ {product.name} — Now available for {price_str}!\n'
            f'{(product.description or "")[:160]}\n'
            f'Message us on Messenger to order today.'
        ).strip()
    return (
        f'✨ {product.name} — এখন মাত্র {price_str}!\n'
        f'{(product.description or "")[:160]}\n'
        f'অর্ডার করতে আমাদের মেসেঞ্জারে ইনবক্স করুন।'
    ).strip()


def generate_product_caption(
    business: Business,
    product: Product,
    reasons: list[str] | None = None,
) -> dict[str, Any]:
    cfg = get_feature_config(business, 'marketing_drafts')
    language = cfg.get('language', 'bn')
    tone = cfg.get('tone', 'friendly')

    # Strictly product-only payload (zero customer PII)
    lang_label = 'Bangla (Bengali)' if language == 'bn' else 'English'
    system_prompt = (
        f'You are a concise e-commerce social media copywriter. Write in {lang_label} '
        f'with a {tone} tone. Include the exact placeholders {{PRODUCT_NAME}} and {{PRICE}} '
        f'in your post. Keep it under 80 words with a clear call to action.'
    )
    user_prompt = (
        f'Product: {{PRODUCT_NAME}}\n'
        f'Category: {getattr(product, "category", "") or "General"}\n'
        f'Description: {(product.description or "")[:300]}\n'
        f'Price: {{PRICE}}\n'
        f'Highlights: {"; ".join(reasons or [])}'
    )

    fallback = _fallback_caption(product, language, reasons or [])
    combined_prompt = f'{system_prompt}\n\n{user_prompt}'
    resp = execute_llm(
        prompt=combined_prompt,
        fallback={'caption': fallback},
        business_id=business.id,
        timeout_seconds=10,
    )

    provider_status = resp.get('provider_status', 'unavailable')
    if provider_status == 'ok' and resp.get('caption'):
        increment_usage(business, 'llm_calls', 1)
        raw_caption = str(resp['caption'])
        # Enforce authoritative DB name and price
        caption = (
            raw_caption.replace('{PRODUCT_NAME}', str(product.name))
            .replace('{PRICE}', f'৳{product.price}')
        )
        if str(product.name) not in caption:
            caption = f'{product.name}\n{caption}'
        if str(product.price) not in caption:
            caption = f'{caption}\nPrice: ৳{product.price}'
        return {
            'caption': caption.strip(),
            'generated_with': {
                'provider': 'groq',
                'model': resp.get('model', 'unknown'),
                'prompt_version': PROMPT_VERSION,
            },
        }

    return {
        'caption': fallback,
        'generated_with': {
            'provider': 'fallback_template',
            'model': 'template',
            'prompt_version': PROMPT_VERSION,
        },
    }
