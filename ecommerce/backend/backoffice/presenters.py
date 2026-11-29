"""Build exact camelCase response bodies for the back office contract."""

from __future__ import annotations

from typing import Any

from django.conf import settings

from backoffice.constants import BADGES, ORDER_STATUS_TRANSITIONS, PAYMENT_STATUS_TRANSITIONS
from backoffice.models import StaffUser
from storefront.presenters import iso


def present_staff(staff: StaffUser) -> dict[str, Any]:
    return {
        "id": staff.public_id,
        "email": staff.email,
        "name": staff.name,
        "role": staff.role,
        "lastSignInAt": iso(staff.last_sign_in_at),
    }


def present_meta() -> dict[str, Any]:
    config = settings.BACKOFFICE
    return {
        "maxUploadBytes": config["MAX_UPLOAD_BYTES"],
        "allowedImageTypes": list(config["ALLOWED_IMAGE_TYPES"]),
        "maxImagesPerProduct": config["MAX_IMAGES_PER_PRODUCT"],
        "badges": list(BADGES),
        "orderStatusTransitions": {key: list(value) for key, value in ORDER_STATUS_TRANSITIONS.items()},
        "paymentStatusTransitions": {
            key: list(value) for key, value in PAYMENT_STATUS_TRANSITIONS.items()
        },
    }
