from django.urls import include, path
from app import frontend_auth
from app import webhook_views

from app.views import (
    AiActionApprovalView,
    AiActionExecuteView,
    AiActionListView,
    AiActionRejectView,
    AiRecommendationListView,
    BusinessAssistantChatView,
    BusinessDiagnosisView,
    BusinessIssueListView,
    CallSummaryView,
    ConversationSummaryView,
    CustomerSummaryView,
    AiAuditTrailView,
    MarketingAssistantView,
    MessageView,
    SupportEscalationView,
    SupportHandoverView,
    SupportReplyView,
    SupportResumeAiView,
)

urlpatterns = [
    path('businesses/<int:business_id>/integrations/steadfast/<int:connection_id>/', include('app.integrations.steadfast.urls')),
    path('businesses/<int:business_id>/integrations/storefront/', include('app.integrations.storefront.urls')),
    path('businesses/<int:business_id>/integrations/tracking/', include('app.integrations.tracking.urls')),
    path('businesses/<int:business_id>/overview/', include('app.overview.urls')),
    path('businesses/<int:business_id>/configuration/', include('app.configuration.urls')),
    path('businesses/<int:business_id>/observability/', include('app.observability.urls')),
    path('businesses/<int:business_id>/intelligence/', include('app.business_intelligence.urls')),
    path('businesses/<int:business_id>/graph/', include('app.business_graph.urls')),
    path('businesses/<int:business_id>/knowledge/', include('app.knowledge_api.urls')),
    path('webhooks/meta/messenger/', webhook_views.MetaMessengerWebhookView.as_view(), name='meta-messenger-webhook'),
    path('frontend/session/', frontend_auth.frontend_session, name='frontend-session'),
    path('frontend/login/', frontend_auth.frontend_login, name='frontend-login'),
    path('frontend/logout/', frontend_auth.frontend_logout, name='frontend-logout'),
    path("", MessageView.as_view(), name="message"),
    path(
        "actions/<int:pk>/approve/",
        AiActionApprovalView.as_view(),
        name="action-approve",
    ),
    path("actions/<int:pk>/reject/", AiActionRejectView.as_view(), name="action-reject"),
    path("actions/<int:pk>/execute/", AiActionExecuteView.as_view(), name="action-execute"),
    path("businesses/<int:business_id>/ai/recommendations/", AiRecommendationListView.as_view(), name="ai-recommendations"),
    path("businesses/<int:business_id>/ai/actions/", AiActionListView.as_view(), name="ai-actions"),
    path(
        "businesses/<int:business_id>/issues/",
        BusinessIssueListView.as_view(),
        name="business-issues",
    ),
    path(
        "businesses/<int:business_id>/ai/assistant/query/",
        BusinessAssistantChatView.as_view(),
        name="ai-assistant-query",
    ),
    path(
        "businesses/<int:business_id>/ai/support/suggest-reply/",
        SupportReplyView.as_view(),
        name="ai-support-reply",
    ),
    path(
        "businesses/<int:business_id>/ai/support/escalate/",
        SupportEscalationView.as_view(),
        name="ai-support-escalate",
    ),
    path(
        "businesses/<int:business_id>/ai/support/handover/",
        SupportHandoverView.as_view(),
        name="ai-support-handover",
    ),
    path(
        "businesses/<int:business_id>/ai/support/resume/",
        SupportResumeAiView.as_view(),
        name="ai-support-resume",
    ),
    path(
        "businesses/<int:business_id>/ai/marketing/explain-campaign/",
        MarketingAssistantView.as_view(),
        name="ai-marketing-explain",
    ),
    path(
        "businesses/<int:business_id>/ai/diagnosis/diagnose-issue/",
        BusinessDiagnosisView.as_view(),
        name="ai-business-diagnosis",
    ),
    path(
        "businesses/<int:business_id>/ai/summarization/conversation/",
        ConversationSummaryView.as_view(),
        name="ai-summarize-conversation",
    ),
    path(
        "businesses/<int:business_id>/ai/summarization/customer/",
        CustomerSummaryView.as_view(),
        name="ai-summarize-customer",
    ),
    path("businesses/<int:business_id>/ai/audit/", AiAuditTrailView.as_view(), name="ai-audit-trail"),
    path(
        "businesses/<int:business_id>/ai/summarization/call/",
        CallSummaryView.as_view(),
        name="ai-summarize-call",
    ),
]

from app import domain_views as domain

urlpatterns += [
    path('businesses/<int:business_id>/variants/<int:pk>/update/', domain.VariantUpdateView.as_view()),
    path('businesses/<int:business_id>/financial-timeline/', domain.FinancialTimelineView.as_view()),
    path('businesses/<int:business_id>/website-performance/', domain.WebsitePerformanceView.as_view()),
    path('businesses/<int:business_id>/overview/', domain.OverviewView.as_view()),
    path('businesses/<int:business_id>/customers/<int:pk>/360/', domain.Customer360View.as_view()),
    path('businesses/<int:business_id>/support-queue/', domain.SupportQueueView.as_view()),
    path('businesses/<int:business_id>/conversations/<int:pk>/assign/', domain.AssignmentView.as_view()),
    path('businesses/<int:business_id>/conversations/<int:pk>/handover/', domain.HandoverView.as_view()),
    path('businesses/<int:business_id>/identity/<slug:command>/', domain.IdentityView.as_view()),
    path('businesses/<int:business_id>/actions/<int:pk>/review/', domain.ActionReviewView.as_view()),
    path('businesses/<int:business_id>/<slug:name>/<int:pk>/transition/', domain.TransitionView.as_view()),
    path('businesses/<int:business_id>/<slug:name>/<int:pk>/', domain.ResourceDetail.as_view()),
    path('businesses/<int:business_id>/<slug:name>/', domain.ResourceList.as_view()),
]

urlpatterns.append(path('businesses/<int:business_id>/messages/<int:pk>/read/', domain.MessageReadView.as_view()))
urlpatterns.append(path('businesses/<int:business_id>/support/unread-count/', domain.SupportUnreadCountView.as_view()))
urlpatterns.append(path('businesses/<int:business_id>/conversations/<int:pk>/mark-read/', domain.ConversationMarkReadView.as_view()))

urlpatterns += [
    path('businesses/<int:business_id>/conversations/<int:pk>/priority/', domain.PriorityView.as_view()),
    path('businesses/<int:business_id>/conversations/<int:pk>/context/', domain.SupportContextView.as_view()),
    path('businesses/<int:business_id>/visitors/<int:pk>/journey/', domain.JourneyView.as_view()),
    path('businesses/<int:business_id>/customers/<int:pk>/retargeting-context/', domain.RetargetingContextView.as_view()),
    path('businesses/<int:business_id>/operations/<slug:operation>/<int:pk>/prepare/', domain.OutboundPreparationView.as_view()),
]

urlpatterns.append(path('businesses/<int:business_id>/graph-context/<slug:kind>/<int:pk>/', domain.GraphContextView.as_view()))

urlpatterns.append(path('businesses/<int:business_id>/callbacks/<int:pk>/schedule/', domain.CallbackScheduleView.as_view()))

urlpatterns += [
    path('businesses/<int:business_id>/identity/merge-candidates/<int:pk>/dry-run/',domain.MergeDryRunView.as_view()),
    path('businesses/<int:business_id>/products/assess/',domain.ProductAssessmentView.as_view()),
]

urlpatterns.append(path('businesses/<int:business_id>/contracts/<slug:owner>/<slug:capability>/',domain.DomainContractView.as_view()))

from app import dialyra_views as dialyra
from app import messenger_views as messenger_api
from app import autopilot_views as autopilot_api

urlpatterns += [
    path('businesses/<int:business_id>/settings/features/', autopilot_api.FeatureSettingsView.as_view(), name='feature-settings'),
    path('businesses/<int:business_id>/settings/usage/', autopilot_api.UsageSummaryView.as_view(), name='usage-summary'),
    path('businesses/<int:business_id>/settings/credentials/', autopilot_api.WorkspaceCredentialView.as_view(), name='workspace-credentials'),
    path('businesses/<int:business_id>/settings/credentials/test/', autopilot_api.WorkspaceCredentialTestView.as_view(), name='workspace-credentials-test'),
    path('businesses/<int:business_id>/marketing/drafts/', autopilot_api.MarketingDraftListView.as_view(), name='marketing-drafts-list'),
    path('businesses/<int:business_id>/marketing/drafts/generate/', autopilot_api.MarketingDraftGenerateView.as_view(), name='marketing-drafts-generate'),
    path('businesses/<int:business_id>/marketing/drafts/<int:pk>/', autopilot_api.MarketingDraftDetailView.as_view(), name='marketing-draft-detail'),
    path('businesses/<int:business_id>/marketing/drafts/<int:pk>/approve/', autopilot_api.MarketingDraftApproveView.as_view(), name='marketing-draft-approve'),
    path('businesses/<int:business_id>/marketing/media/<path:rel_path>', autopilot_api.MarketingMediaView.as_view(), name='marketing-media'),
]

urlpatterns += [
    path('businesses/<int:business_id>/conversations/<int:conversation_id>/messenger/reply/', messenger_api.MessengerReplyView.as_view(), name='messenger-reply'),
    path('businesses/<int:business_id>/integrations/messenger/status/', messenger_api.MessengerStatusView.as_view(), name='messenger-status'),
    path('businesses/<int:business_id>/integrations/messenger/oauth/start/', messenger_api.MessengerOAuthStartView.as_view(), name='messenger-oauth-start'),
    path('businesses/<int:business_id>/integrations/messenger/oauth/callback/', messenger_api.MessengerOAuthCallbackView.as_view(), name='messenger-oauth-callback'),
    path('businesses/<int:business_id>/integrations/messenger/connect/', messenger_api.MessengerConnectView.as_view(), name='messenger-connect'),
    path('businesses/<int:business_id>/integrations/messenger/disconnect/', messenger_api.MessengerDisconnectView.as_view(), name='messenger-disconnect'),
    path('platform/messenger/webhook-status/', messenger_api.MessengerPlatformWebhookStatusView.as_view(), name='messenger-platform-webhook-status'),
]


urlpatterns += [
    path('businesses/<int:business_id>/dialyra/status/', dialyra.DialyraStatusView.as_view(), name='dialyra-status'),
    path('businesses/<int:business_id>/dialyra/calls/originate/', dialyra.DialyraOriginateCallView.as_view(), name='dialyra-originate-call'),
    path('businesses/<int:business_id>/dialyra/trunks/', dialyra.DialyraSipTrunkListView.as_view(), name='dialyra-trunks'),
    path('businesses/<int:business_id>/dialyra/trunks/<int:trunk_id>/status/', dialyra.DialyraSipTrunkStatusView.as_view(), name='dialyra-trunk-status'),
    path('businesses/<int:business_id>/dialyra/trunks/<int:trunk_id>/test/', dialyra.DialyraSipTrunkTestView.as_view(), name='dialyra-trunk-test'),
    path('businesses/<int:business_id>/dialyra/trunks/<int:trunk_id>/reload/', dialyra.DialyraSipTrunkReloadView.as_view(), name='dialyra-trunk-reload'),
    path('businesses/<int:business_id>/dialyra/flows/', dialyra.DialyraFlowListView.as_view(), name='dialyra-flows'),
    path('businesses/<int:business_id>/dialyra/webhook/', dialyra.DialyraWebhookView.as_view(), name='dialyra-business-webhook'),
    path('dialyra/webhook/', dialyra.DialyraWebhookView.as_view(), name='dialyra-webhook'),
]

