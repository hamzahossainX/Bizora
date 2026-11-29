"""Tests for staff authentication and back office meta."""

from __future__ import annotations

import json

from django.contrib.auth.hashers import make_password
from django.test import Client, TestCase
from django.urls import reverse
from rest_framework.test import APIRequestFactory

from backoffice.auth import StaffPrincipal, require_admin, require_staff
from backoffice.models import StaffLoginAttempt, StaffSession, StaffUser
from storefront.errors import StorefrontError


class StaffAuthTests(TestCase):
    def setUp(self) -> None:
        self.admin = StaffUser.objects.create(
            public_id="stf_001",
            email="admin@aurelo.test",
            name="Rahim Uddin",
            role=StaffUser.ROLE_ADMIN,
            password=make_password("admin-pass-123"),
        )
        self.viewer = StaffUser.objects.create(
            public_id="stf_002",
            email="viewer@aurelo.test",
            name="Mitu Akter",
            role=StaffUser.ROLE_VIEWER,
            password=make_password("viewer-pass-123"),
        )
        self.client = Client()

    def sign_in(self, email: str = "admin@aurelo.test", password: str = "admin-pass-123"):
        return self.client.post(
            reverse("admin-sign-in"),
            data=json.dumps({"email": email, "password": password}),
            content_type="application/json",
        )

    def test_sign_in_returns_staff_and_cookie(self) -> None:
        response = self.sign_in()
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(
            body["staff"],
            {
                "id": "stf_001",
                "email": "admin@aurelo.test",
                "name": "Rahim Uddin",
                "role": "admin",
                "lastSignInAt": body["staff"]["lastSignInAt"],
            },
        )
        self.assertIsNotNone(body["staff"]["lastSignInAt"])
        cookie = response.cookies["aur_admin_session"]
        self.assertEqual(cookie["httponly"], True)
        self.assertEqual(cookie["samesite"], "Lax")
        self.assertEqual(cookie["max-age"], 43200)
        self.assertTrue(StaffSession.objects.filter(staff=self.admin).exists())

    def test_invalid_credentials_are_rate_limited(self) -> None:
        for _ in range(5):
            response = self.sign_in(password="wrong-pass")
            self.assertEqual(response.status_code, 401)
            self.assertEqual(response.json()["error"]["code"], "INVALID_CREDENTIALS")
        self.assertEqual(StaffLoginAttempt.objects.filter(successful=False).count(), 5)

        response = self.sign_in()
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.json()["error"]["code"], "RATE_LIMITED")
        self.assertEqual(response["Retry-After"], "60")

    def test_me_requires_staff_session(self) -> None:
        response = self.client.get(reverse("admin-me"))
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["error"]["code"], "UNAUTHENTICATED")

        self.sign_in()
        response = self.client.get(reverse("admin-me"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["staff"]["email"], "admin@aurelo.test")

    def test_sign_out_revokes_session(self) -> None:
        self.sign_in()
        self.assertEqual(StaffSession.objects.filter(revoked_at__isnull=True).count(), 1)

        response = self.client.post(reverse("admin-sign-out"))
        self.assertEqual(response.status_code, 204)
        self.assertEqual(StaffSession.objects.filter(revoked_at__isnull=False).count(), 1)
        self.assertEqual(self.client.get(reverse("admin-me")).status_code, 401)

    def test_meta_matches_contract(self) -> None:
        self.sign_in()
        response = self.client.get(reverse("admin-meta"))
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["maxUploadBytes"], 5242880)
        self.assertEqual(
            body["allowedImageTypes"], ["image/jpeg", "image/png", "image/webp"]
        )
        self.assertEqual(body["maxImagesPerProduct"], 12)
        self.assertEqual(body["badges"], ["new", "sale", "bestseller"])
        self.assertEqual(body["orderStatusTransitions"]["placed"], ["processing", "cancelled"])
        self.assertEqual(body["paymentStatusTransitions"]["pending"], ["paid"])

    def test_require_admin_rejects_viewer(self) -> None:
        request = APIRequestFactory().get("/v1/admin/meta")
        request.user = StaffPrincipal(self.viewer)
        self.assertEqual(require_staff(request), self.viewer)
        with self.assertRaises(StorefrontError) as raised:
            require_admin(request)
        self.assertEqual(raised.exception.status_code, 403)
        self.assertEqual(raised.exception.code, "FORBIDDEN")
