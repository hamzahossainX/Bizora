from django.core.exceptions import PermissionDenied, ValidationError
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from app.models import (
    AiAction,
    Business,
    BusinessIssue,
    Call,
    Campaign,
    Conversation,
    Order,
)
from app.serializers import (
    AiActionApprovalSerializer,
    AiActionSerializer,
    AiRecommendationSerializer,
    BusinessIssueSerializer,
    MessageSerializer,
)
from app.serializers.ai import (
    BusinessAssistantQuerySerializer,
    BusinessDiagnosisRequestSerializer,
    CallSummaryRequestSerializer,
    CampaignExplanationRequestSerializer,
    ConversationSummaryRequestSerializer,
    SupportEscalationRequestSerializer,
    SupportHandoverRequestSerializer,
    SupportReplyRequestSerializer,
    SupportResumeAiRequestSerializer,
)
from app.services.actions import approve_action, execute_action, reject_action
from app.services.ai import (
    ask_business_assistant,
    diagnose_business_issue,
    evaluate_escalation,
    explain_campaign_performance,
    generate_handover_summary,
    generate_suggested_reply,
    resume_ai_handling,
    summarize_call,
    summarize_support_conversation,
)
from app.services.authorization import require_business_access


class BusinessScopedAPIView(APIView):
    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        business_id = kwargs.get("business_id")
        if business_id is not None:
            business = get_object_or_404(Business, pk=business_id)
            require_business_access(request.user, business)
            self.business = business


class MessageView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        serializer = MessageSerializer({"message": "Bizora API is running."})
        return Response(serializer.data)


class AiActionApprovalView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        action = get_object_or_404(AiAction, pk=pk)

        try:
            require_business_access(request.user, action.business, roles={"OWNER", "ADMIN", "OPERATOR"})
        except PermissionDenied:
            return Response({"error": "Business access required."}, status=status.HTTP_403_FORBIDDEN)

        serializer = AiActionApprovalSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        try:
            approved_action = approve_action(
                action=action,
                user=request.user,
                approval_note=serializer.validated_data["approval_note"],
            )
        except ValidationError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_409_CONFLICT)
        return Response(
            AiActionSerializer(approved_action).data, status=status.HTTP_200_OK
        )


class AiActionRejectView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        action = get_object_or_404(AiAction, pk=pk)
        try:
            require_business_access(request.user, action.business, roles={"OWNER", "ADMIN", "OPERATOR"})
            from app.serializers.action import AiActionApprovalSerializer
            serializer = AiActionApprovalSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            rejected = reject_action(action, request.user, serializer.validated_data["approval_note"])
        except PermissionDenied:
            return Response({"error": "Business access required."}, status=status.HTTP_403_FORBIDDEN)
        except ValidationError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_409_CONFLICT)
        return Response(AiActionSerializer(rejected).data, status=status.HTTP_200_OK)


class AiActionExecuteView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        action = get_object_or_404(AiAction, pk=pk)
        try:
            require_business_access(request.user, action.business, roles={"OWNER", "ADMIN", "OPERATOR"})
            executed = execute_action(action)
        except PermissionDenied:
            return Response({"error": "Business operator access required."}, status=status.HTTP_403_FORBIDDEN)
        except ValidationError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_409_CONFLICT)
        return Response(AiActionSerializer(executed).data, status=status.HTTP_200_OK)


class AiRecommendationListView(BusinessScopedAPIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, business_id):
        from app.models import AiRecommendation
        rows = AiRecommendation.objects.filter(business_id=business_id)
        return Response(AiRecommendationSerializer(rows, many=True).data)


class AiActionListView(BusinessScopedAPIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, business_id):
        rows = AiAction.objects.filter(business_id=business_id).order_by("-created_at")
        return Response(AiActionSerializer(rows, many=True).data)


class BusinessIssueListView(BusinessScopedAPIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, business_id):
        issues = BusinessIssue.objects.filter(business_id=business_id, status="OPEN")
        serializer = BusinessIssueSerializer(issues, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)


class BusinessAssistantChatView(BusinessScopedAPIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, business_id):
        business = self.business

        serializer = BusinessAssistantQuerySerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        result = ask_business_assistant(
            business=business,
            user_query=serializer.validated_data["query"],
            conversation_id=serializer.validated_data.get("conversation_id"),
            intent=serializer.validated_data.get(
                "intent", "business_performance_inquiry"
            ),
        )
        return Response(result, status=status.HTTP_200_OK)


class SupportReplyView(BusinessScopedAPIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, business_id):
        business = self.business
        serializer = SupportReplyRequestSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        conversation = get_object_or_404(
            Conversation,
            pk=serializer.validated_data["conversation_id"],
            business=business,
        )
        order = None
        if serializer.validated_data.get("order_id") is not None:
            order = get_object_or_404(
                Order,
                pk=serializer.validated_data["order_id"], business=business,
                customer_id=conversation.customer_id,
            )

        result = generate_suggested_reply(
            business=business,
            conversation=conversation,
            order=order,
            intent=serializer.validated_data.get("intent", "refund_inquiry"),
        )
        return Response(result, status=status.HTTP_200_OK)


class SupportEscalationView(BusinessScopedAPIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, business_id):
        business = self.business
        serializer = SupportEscalationRequestSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        conversation = get_object_or_404(
            Conversation,
            pk=serializer.validated_data["conversation_id"],
            business=business,
        )
        result = evaluate_escalation(
            business=business,
            conversation=conversation,
            customer_message=serializer.validated_data["customer_message"],
        )
        return Response(result, status=status.HTTP_200_OK)


class SupportHandoverView(BusinessScopedAPIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, business_id):
        business = self.business
        serializer = SupportHandoverRequestSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        conversation = get_object_or_404(
            Conversation,
            pk=serializer.validated_data["conversation_id"],
            business=business,
        )
        result = generate_handover_summary(
            business=business,
            conversation=conversation,
        )
        return Response(result, status=status.HTTP_200_OK)


class SupportResumeAiView(BusinessScopedAPIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, business_id):
        business = self.business
        serializer = SupportResumeAiRequestSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        conversation = get_object_or_404(
            Conversation,
            pk=serializer.validated_data["conversation_id"],
            business=business,
        )
        result = resume_ai_handling(
            business=business,
            conversation=conversation,
            agent_notes=serializer.validated_data.get("agent_notes"),
        )
        return Response(result, status=status.HTTP_200_OK)



class MarketingAssistantView(BusinessScopedAPIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, business_id):
        business = self.business
        serializer = CampaignExplanationRequestSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        campaign = get_object_or_404(
            Campaign,
            pk=serializer.validated_data["campaign_id"],
            business=business,
        )
        result = explain_campaign_performance(
            business=business, campaign=campaign
        )
        return Response(result, status=status.HTTP_200_OK)


class BusinessDiagnosisView(BusinessScopedAPIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, business_id):
        business = self.business
        serializer = BusinessDiagnosisRequestSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        issue = get_object_or_404(
            BusinessIssue,
            pk=serializer.validated_data["issue_id"],
            business=business,
        )
        result = diagnose_business_issue(business=business, issue=issue)
        return Response(result, status=status.HTTP_200_OK)


class ConversationSummaryView(BusinessScopedAPIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, business_id):
        business = self.business
        serializer = ConversationSummaryRequestSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        conversation = get_object_or_404(
            Conversation,
            pk=serializer.validated_data["conversation_id"],
            business=business,
        )
        result = summarize_support_conversation(conversation=conversation)
        return Response(result, status=status.HTTP_200_OK)


class CustomerSummaryView(BusinessScopedAPIView):
    """POST: on-demand AI summary of one customer (advisory; nothing is stored on the customer)."""

    permission_classes = (IsAuthenticated,)

    def post(self, request, business_id):
        from app.models import Customer
        from app.services.ai_summarization import summarize_customer

        customer_id = request.data.get("customer_id")
        if not isinstance(customer_id, int) or isinstance(customer_id, bool) or customer_id < 1:
            return Response({"customer_id": ["A positive integer is required."]}, status=status.HTTP_400_BAD_REQUEST)
        customer = get_object_or_404(Customer, pk=customer_id, business=self.business)
        return Response(summarize_customer(self.business, customer), status=status.HTTP_200_OK)


class AiAuditTrailView(BusinessScopedAPIView):
    """GET: AI interactions (assistant, support, diagnosis, summaries, action lifecycle) and human
    reviews of AI actions for this business, newest first. Prompts are not exposed."""

    permission_classes = (IsAuthenticated,)
    LIMIT = 100

    def get(self, request, business_id):
        from app.models import AiConversation, AiMessage, DomainAudit

        business = self.business
        conversations = list(AiConversation.objects.filter(business=business).order_by("-started_at", "-id")[: self.LIMIT])
        answers = {}
        for msg in AiMessage.objects.filter(ai_conversation__in=conversations).exclude(role="USER").order_by("created_at", "id"):
            answers[msg.ai_conversation_id] = msg
        events = []
        for conv in conversations:
            msg = answers.get(conv.id)
            meta = (msg.response_metadata or {}) if msg else {}
            events.append({
                "id": f"ai-{conv.id}",
                "kind": "ACTION_LIFECYCLE" if conv.conversation_type == "ACTION_AUDIT" else "AI_INTERACTION",
                "type": conv.conversation_type,
                "title": conv.title,
                "occurred_at": conv.started_at.isoformat() if conv.started_at else None,
                "model": msg.model if msg else None,
                "tokens": msg.tokens_used if msg else None,
                "provider_status": meta.get("provider_status"),
                "action_id": (msg.context_reference or {}).get("action_id") if msg and isinstance(msg.context_reference, dict) else None,
                "customer_id": conv.customer_id,
                "support_conversation_id": conv.support_conversation_id,
                "excerpt": (msg.content or "")[:300] if msg else None,
                "actor_id": None,
            })
        reviews = DomainAudit.objects.filter(business=business, entity_type__in=["AiAction", "AiRecommendation"]).order_by("-created_at")[: self.LIMIT]
        for row in reviews:
            events.append({
                "id": f"audit-{row.id}", "kind": "HUMAN_REVIEW", "type": row.entity_type, "title": row.action,
                "occurred_at": row.created_at.isoformat() if row.created_at else None, "model": None, "tokens": None,
                "provider_status": None, "action_id": row.entity_id if row.entity_type == "AiAction" else None,
                "customer_id": None, "support_conversation_id": None,
                "excerpt": (row.evidence or {}).get("reason") if isinstance(row.evidence, dict) else None,
                "actor_id": row.actor_id,
            })
        events.sort(key=lambda e: e["occurred_at"] or "", reverse=True)
        return Response({"count": len(events[: self.LIMIT]), "truncated": len(events) > self.LIMIT, "results": events[: self.LIMIT]})


class CallSummaryView(BusinessScopedAPIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, business_id):
        business = self.business
        serializer = CallSummaryRequestSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        call = get_object_or_404(
            Call, pk=serializer.validated_data["call_id"], business=business
        )
        result = summarize_call(call=call)
        return Response(result, status=status.HTTP_200_OK)
