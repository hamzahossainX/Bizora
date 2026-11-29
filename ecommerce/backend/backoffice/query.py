"""Query parameter helpers shared by the back office read APIs."""

from __future__ import annotations

from typing import Any, Mapping

from backoffice.presenters import paginated


def query_one(params: Mapping[str, Any], key: str) -> str | None:
    value = params.get(key)
    if value is None:
        return None
    if isinstance(value, (list, tuple)):
        value = value[0] if value else None
    return None if value is None else str(value)


def parse_positive_int(value: str | None, default: int, maximum: int | None = None) -> int:
    if value is None or not value.isdigit():
        return default
    parsed = max(1, int(value))
    return min(parsed, maximum) if maximum is not None else parsed


def paginate(items: list[Any], params: Mapping[str, Any]) -> dict[str, Any]:
    page = parse_positive_int(query_one(params, "page"), 1)
    page_size = parse_positive_int(query_one(params, "pageSize"), 25, maximum=100)
    offset = (page - 1) * page_size
    return paginated(items[offset : offset + page_size], page, page_size, len(items))
