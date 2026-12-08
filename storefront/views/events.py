"""Browser behaviour events (first-party tracking)."""

from __future__ import annotations

from rest_framework.response import Response

from storefront.auth import current_account
from storefront.services import tracking
from storefront.throttling import EventsThrottle
from storefront.views.base import StorefrontAPIView


class EventsView(StorefrontAPIView):
    def get_throttles(self):
        return [EventsThrottle()]

    def post(self, request):
        account = current_account(request)
        accepted, visitor_key = tracking.ingest_batch(
            self.store, request, request.data, account.customer_id if account else None
        )
        response = Response({"accepted": accepted}, status=202)
        if tracking.visitor_key_from_request(request) != visitor_key:
            tracking.set_visitor_cookie(response, visitor_key)
        return response
