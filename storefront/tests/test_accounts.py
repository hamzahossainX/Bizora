"""Phase 4: customer accounts linked to canonical Bizora customers."""

from __future__ import annotations

from django.conf import settings
from django.test import TestCase

from app import models as core
from storefront.models import CustomerAccount, CustomerSession
from storefront.tests.helpers import StorefrontClient, make_store, reset_throttles

REGISTRATION = {"firstName": "Nadia", "lastName": "Rahman", "email": "Nadia@Example.com", "password": "secret-pass-1"}
COOKIE = settings.STOREFRONT["SESSION_COOKIE"]


class AccountTests(TestCase):
    def setUp(self):
        reset_throttles()
        self.store = make_store("karughor")
        self.client = StorefrontClient("karughor")

    def register(self, client=None, **overrides):
        return (client or self.client).sf_post("/auth/register", {**REGISTRATION, **overrides})

    def test_register_signs_in_and_creates_canonical_customer(self):
        response = self.register()
        self.assertEqual(response.status_code, 201, response.content)
        customer = response.json()["customer"]
        self.assertEqual(customer["email"], "nadia@example.com")
        self.assertEqual(set(customer), {"id", "email", "firstName", "lastName", "createdAt"})
        cookie = response.cookies[COOKIE]
        self.assertTrue(cookie["httponly"])
        self.assertEqual(cookie["samesite"], "Lax")

        me = self.client.sf_get("/auth/me")
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()["customer"]["id"], customer["id"])

        account = CustomerAccount.objects.get(public_id=customer["id"])
        canonical = account.customer
        self.assertEqual(canonical.business_id, self.store.business_id)
        self.assertEqual((canonical.first_name, canonical.last_name), ("Nadia", "Rahman"))
        self.assertTrue(
            core.CustomerContact.objects.filter(
                customer=canonical, contact_type="EMAIL", normalized_value="nadia@example.com"
            ).exists()
        )
        self.assertTrue(
            core.CustomerExternalReference.objects.filter(
                customer=canonical,
                integration_connection=self.store.connection,
                external_customer_id=customer["id"],
            ).exists()
        )

    def test_register_links_existing_customer_with_same_email(self):
        existing = core.Customer.objects.create(business=self.store.business, display_name="Guest Nadia")
        core.CustomerContact.objects.create(
            customer=existing, contact_type="EMAIL", value="nadia@example.com", normalized_value="nadia@example.com", is_primary=True
        )
        self.register()
        self.assertEqual(CustomerAccount.objects.get().customer_id, existing.id)
        self.assertEqual(core.Customer.objects.filter(business=self.store.business).count(), 1)

    def test_duplicate_email_is_rejected(self):
        self.register()
        response = self.register(client=StorefrontClient("karughor"), email="nadia@EXAMPLE.com")
        self.assertEqual(response.status_code, 409)
        error = response.json()["error"]
        self.assertEqual(error["code"], "EMAIL_TAKEN")
        self.assertIn("email", error["fields"])

    def test_same_email_can_register_in_another_business(self):
        make_store("other-shop")
        self.register()
        self.assertEqual(self.register(client=StorefrontClient("other-shop")).status_code, 201)
        self.assertEqual(CustomerAccount.objects.filter(email="nadia@example.com").count(), 2)

    def test_session_is_not_valid_for_another_business(self):
        make_store("other-shop")
        token = self.register().cookies[COOKIE].value
        other = StorefrontClient("other-shop")
        other.cookies[COOKIE] = token
        self.assertEqual(other.sf_get("/auth/me").status_code, 401)

    def test_registration_validation(self):
        response = self.client.sf_post("/auth/register", {**REGISTRATION, "password": "short"})
        self.assertEqual(response.status_code, 400)
        self.assertIn("password", response.json()["error"]["fields"])

    def test_sign_in_sign_out_revokes_session(self):
        self.register()
        guest = StorefrontClient("karughor")
        bad = guest.sf_post("/auth/sign-in", {"email": "nadia@example.com", "password": "wrong-pass"})
        self.assertEqual(bad.status_code, 401)
        self.assertEqual(bad.json()["error"]["code"], "INVALID_CREDENTIALS")

        ok = guest.sf_post("/auth/sign-in", {"email": "NADIA@example.com", "password": REGISTRATION["password"]})
        self.assertEqual(ok.status_code, 200)
        token = ok.cookies[COOKIE].value
        self.assertEqual(guest.sf_get("/auth/me").status_code, 200)

        self.assertEqual(guest.sf_post("/auth/sign-out").status_code, 204)
        replay = StorefrontClient("karughor")
        replay.cookies[COOKIE] = token
        response = replay.sf_get("/auth/me")
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["error"]["code"], "UNAUTHENTICATED")
        self.assertTrue(CustomerSession.objects.filter(revoked_at__isnull=False).exists())

    def test_tampered_token_is_a_guest(self):
        self.client.cookies[COOKIE] = "not-a-token"
        self.assertEqual(self.client.sf_get("/auth/me").status_code, 401)
        self.assertEqual(self.client.sf_get("/store").status_code, 200)

    def test_repeated_failures_are_rate_limited(self):
        self.register()
        guest = StorefrontClient("karughor")
        for _ in range(5):
            guest.sf_post("/auth/sign-in", {"email": "nadia@example.com", "password": "wrong-pass"})
        response = guest.sf_post("/auth/sign-in", {"email": "nadia@example.com", "password": REGISTRATION["password"]})
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.json()["error"]["code"], "RATE_LIMITED")
