"""Database models for the Aurelo back office API."""

from __future__ import annotations

from django.db import models

from storefront.models import Order


class StaffUser(models.Model):
    ROLE_ADMIN = "admin"
    ROLE_VIEWER = "viewer"
    ROLE_CHOICES = [
        (ROLE_ADMIN, "Admin"),
        (ROLE_VIEWER, "Viewer"),
    ]

    public_id = models.CharField(max_length=64, unique=True)
    email = models.EmailField(max_length=254, unique=True)
    name = models.CharField(max_length=120)
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default=ROLE_VIEWER)
    password = models.CharField(max_length=255)
    last_sign_in_at = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "backoffice_staff_user"
        ordering = ["public_id"]

    def __str__(self) -> str:
        return self.email

    @property
    def is_admin(self) -> bool:
        return self.role == self.ROLE_ADMIN


class StaffSession(models.Model):
    token_hash = models.CharField(max_length=64, unique=True)
    staff = models.ForeignKey(StaffUser, on_delete=models.CASCADE, related_name="sessions")
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "backoffice_staff_session"
        indexes = [
            models.Index(fields=["token_hash", "expires_at"], name="bo_session_token_exp_idx"),
            models.Index(fields=["staff", "expires_at"], name="bo_session_staff_exp_idx"),
        ]

    def __str__(self) -> str:
        return f"session for {self.staff.email}"


class StaffLoginAttempt(models.Model):
    email = models.EmailField(max_length=254)
    occurred_at = models.DateTimeField(auto_now_add=True)
    successful = models.BooleanField(default=False)

    class Meta:
        db_table = "backoffice_staff_login_attempt"
        indexes = [models.Index(fields=["email", "occurred_at"], name="bo_login_email_time_idx")]

    def __str__(self) -> str:
        return f"login attempt for {self.email}"


class Media(models.Model):
    public_id = models.CharField(max_length=64, unique=True)
    file = models.FileField(upload_to="admin-media/%Y/%m/", blank=True, null=True)
    url = models.CharField(max_length=500, blank=True)
    alt = models.CharField(max_length=500, blank=True)
    width = models.PositiveIntegerField(default=1)
    height = models.PositiveIntegerField(default=1)
    content_type = models.CharField(max_length=100, blank=True)
    size_bytes = models.BigIntegerField(default=0)
    filename = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "backoffice_media"
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return self.public_id


class OrderEvent(models.Model):
    TYPE_PLACED = "placed"
    TYPE_STATUS = "status"
    TYPE_PAYMENT = "payment"
    TYPE_NOTE = "note"
    TYPE_CHOICES = [
        (TYPE_PLACED, "Placed"),
        (TYPE_STATUS, "Status changed"),
        (TYPE_PAYMENT, "Payment changed"),
        (TYPE_NOTE, "Note added"),
    ]

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="events")
    occurred_at = models.DateTimeField()
    event_type = models.CharField(max_length=20, choices=TYPE_CHOICES)
    from_status = models.CharField(max_length=20, blank=True, null=True)
    to_status = models.CharField(max_length=20, blank=True, null=True)
    actor = models.CharField(max_length=254, blank=True, null=True)
    note = models.TextField(blank=True, null=True)

    class Meta:
        db_table = "backoffice_order_event"
        ordering = ["occurred_at", "id"]
        indexes = [models.Index(fields=["order", "occurred_at"], name="bo_event_order_time_idx")]

    def __str__(self) -> str:
        return f"{self.order.number} — {self.event_type}"
