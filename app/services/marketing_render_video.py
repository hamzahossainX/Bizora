"""
MoviePy + imageio-ffmpeg slideshow MP4 renderer for Marketing Autopilot.
Produces 8-10s 1080x1080 H.264 (yuv420p, faststart) MP4 in MEDIA_ROOT/marketing/<business>/.
"""
from __future__ import annotations

import tempfile
from pathlib import Path

import numpy as np
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from moviepy import ImageClip, concatenate_videoclips
from PIL import Image, ImageDraw

from app.models import Business, Product, ProductImage
from app.services.autopilot_config import get_feature_config, increment_usage
from app.services.marketing_render_image import _load_font, _load_product_photo


def render_marketing_video(business: Business, product: Product, draft_id: int) -> str:
    """Renders an 8-10s 1080x1080 MP4 slideshow and returns relative path under MEDIA_ROOT."""
    m_cfg = get_feature_config(business, 'marketing_drafts')
    v_cfg = get_feature_config(business, 'video_posts')
    primary_hex = str(m_cfg.get('brand_primary_color') or '#1877F2')
    bg_hex = str(m_cfg.get('brand_bg_color') or '#F8FAFC')
    duration = max(8, min(15, int(v_cfg.get('duration_seconds', 8))))

    # Collect 2-5 frames (use product photos if available, else branded slides)
    frames: list[np.ndarray] = []
    base_photo = _load_product_photo(product)
    slide_labels = [
        f'{product.name}',
        f'Special Price: BDT {product.price}',
        f'{business.name} — Order Now',
    ]

    for idx, label in enumerate(slide_labels):
        canvas = Image.new('RGB', (1080, 1080), color=bg_hex)
        draw = ImageDraw.Draw(canvas)
        draw.rectangle([(0, 0), (1080, 100)], fill=primary_hex)
        draw.text((40, 28), str(business.name or 'Bizora')[:36], fill='#FFFFFF', font=_load_font(36))

        if base_photo is not None:
            p_copy = base_photo.copy()
            p_copy.thumbnail((820, 620))
            canvas.paste(p_copy, ((1080 - p_copy.width) // 2, 140 + (620 - p_copy.height) // 2))
        else:
            draw.rectangle([(140, 180), (940, 720)], fill='#E2E8F0', outline=primary_hex, width=4)

        draw.rectangle([(0, 800), (1080, 1080)], fill='#FFFFFF')
        draw.text((48, 860), label[:42], fill='#0F172A', font=_load_font(42))
        frames.append(np.array(canvas))

    per_slide = duration / len(frames)
    clips = [ImageClip(f).with_duration(per_slide) for f in frames]
    final_clip = concatenate_videoclips(clips, method='compose')

    rel_path = f'marketing/{business.id}/draft_{draft_id}.mp4'
    if default_storage.exists(rel_path):
        default_storage.delete(rel_path)

    with tempfile.NamedTemporaryFile(suffix='.mp4', delete=True) as tmp:
        final_clip.write_videofile(
            tmp.name,
            fps=12,
            codec='libx264',
            audio=False,
            ffmpeg_params=['-pix_fmt', 'yuv420p', '-movflags', '+faststart'],
            logger=None,
        )
        final_clip.close()
        tmp.seek(0)
        saved_path = default_storage.save(rel_path, ContentFile(tmp.read()))

    increment_usage(business, 'videos', 1)
    return saved_path
