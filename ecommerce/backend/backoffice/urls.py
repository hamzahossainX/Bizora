"""URL configuration for the back office API, mounted at /v1/admin/."""

from django.urls import path

from backoffice.views import MetaView, MeView, SignInView, SignOutView

urlpatterns = [
    path("auth/sign-in", SignInView.as_view(), name="admin-sign-in"),
    path("auth/sign-out", SignOutView.as_view(), name="admin-sign-out"),
    path("auth/me", MeView.as_view(), name="admin-me"),
    path("meta", MetaView.as_view(), name="admin-meta"),
]
