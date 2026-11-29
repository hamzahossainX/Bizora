"""Shared back office contract constants."""

ORDER_STATUS_TRANSITIONS: dict[str, list[str]] = {
    "placed": ["processing", "cancelled"],
    "processing": ["shipped", "cancelled"],
    "shipped": ["delivered"],
    "delivered": [],
    "cancelled": [],
}

PAYMENT_STATUS_TRANSITIONS: dict[str, list[str]] = {
    "pending": ["paid"],
    "paid": ["refunded"],
    "refunded": [],
}

BADGES = ["new", "sale", "bestseller"]
