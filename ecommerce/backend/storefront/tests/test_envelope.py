from rest_framework.test import APIClient

from django.test import TestCase


class ErrorEnvelopeTests(TestCase):
    def setUp(self) -> None:
        self.client = APIClient()

    def test_unknown_route_uses_contract_error_envelope(self) -> None:
        response = self.client.get("/v1/this-route-does-not-exist")

        assert response.status_code == 404
        assert response.headers["x-request-id"]
        body = response.json()
        assert set(body) == {"error"}
        error = body["error"]
        assert error["code"] == "NOT_FOUND"
        assert isinstance(error["message"], str)
        assert error["fields"] is None
        assert error["details"] is None
        assert error["requestId"] == response.headers["x-request-id"]

    def test_health_endpoint(self) -> None:
        response = self.client.get("/healthz")
        assert response.status_code == 200
        assert response.json() == {"status": "ok"}
