"""Django admin registrations for the back office models."""

from django.contrib import admin

from .models import Media, OrderEvent, StaffLoginAttempt, StaffSession, StaffUser

admin.site.register(StaffUser)
admin.site.register(StaffSession)
admin.site.register(StaffLoginAttempt)
admin.site.register(Media)
admin.site.register(OrderEvent)
