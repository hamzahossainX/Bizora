"""
Business Assistant Service (Feature 1).
Provides natural language querying, cross-domain answer formulation,
conversational session management, and evidence-backed claims.
"""

import json
from typing import Any

from django.utils import timezone

from app.models import AiConversation, AiMessage, Business, Customer
from app.services.ai_context import assemble_full_ai_context


def classify_user_intent(query: str, default_intent: str = "business_performance_inquiry") -> str:
    """Classifies user intent from natural language inquiry keywords if default is provided."""
    if default_intent and default_intent != "business_performance_inquiry":
        return default_intent
    q = query.lower()
    if any(k in q for k in ["refund", "return", "cancel", "exchange"]):
        return "refund_and_cancellation_inquiry"
    if any(k in q for k in ["delivery", "courier", "shipping", "shipment", "pathao", "steadfast", "delay", "failed"]):
        return "delivery_performance_inquiry"
    if any(k in q for k in ["campaign", "ads", "facebook", "roas", "marketing", "spend", "clicks", "ad"]):
        return "marketing_performance_inquiry"
    if any(k in q for k in ["product", "stock", "inventory", "shoe", "variant"]):
        return "product_inventory_inquiry"
    if any(k in q for k in ["customer", "churn", "repeat", "ltv", "buyer"]):
        return "customer_behavior_inquiry"
    return default_intent


def ask_business_assistant(
    business: Business,
    user_query: str,
    conversation_id: int | None = None,
    customer: Customer | None = None,
    intent: str = "business_performance_inquiry",
    model_name: str | None = None,
) -> dict[str, Any]:
    """
    Feature 1: Business Assistant.
    Maintains conversational session via AiConversation and AiMessage,
    assembles cross-domain business context and multi-turn dialogue history,
    calls LLM via execute_llm_with_timeout, and returns an evidence-grounded answer.
    """
    now = timezone.now()
    from app.services.authorization import ensure_same_business
    ensure_same_business(business, customer)
    resolved_intent = classify_user_intent(user_query, intent)

    # Retrieve or create conversation session
    if conversation_id:
        conversation = AiConversation.objects.filter(
            id=conversation_id, business=business,
            conversation_type="BUSINESS_ASSISTANT", status="ACTIVE"
        ).first()
        if not conversation:
            conversation = AiConversation.objects.create(
                business=business,
                customer=customer,
                conversation_type="BUSINESS_ASSISTANT",
                status="ACTIVE",
                title=f"Query: {user_query[:50]}",
                started_at=now,
            )
    else:
        conversation = AiConversation.objects.create(
            business=business,
            customer=customer,
            conversation_type="BUSINESS_ASSISTANT",
            status="ACTIVE",
            title=f"Query: {user_query[:50]}",
            started_at=now,
        )

    # Save incoming user message (Audit: Feature 17)
    user_msg = AiMessage.objects.create(
        ai_conversation=conversation,
        role="USER",
        content=user_query,
        response_metadata={"intent": resolved_intent},
    )

    # Prior turns of this session (follow-up context), oldest first.
    prior_messages = (
        AiMessage.objects.filter(ai_conversation=conversation, role__in=["USER", "ASSISTANT"])
        .exclude(id=user_msg.id)
        .order_by("-created_at", "-id")[:6]
    )
    history = [{"role": msg.role.lower(), "content": msg.content} for msg in reversed(list(prior_messages))]

    # Facts and issues are still returned for the UI's evidence panel.
    context = assemble_full_ai_context(business=business, intent=resolved_intent, customer=customer)

    # Answer from read-only data tools (tool calling on Groq, deterministic pre-retrieval otherwise).
    from app.services.ai_agent import answer_question

    result = answer_question(business, user_query, history)
    answer_content = result.content
    tokens_used = result.tokens_used
    answered_by = result.model or "fallback"

    # Save assistant message with the sources it was grounded in (Feature 17: AI Audit)
    assistant_msg = AiMessage.objects.create(
        ai_conversation=conversation,
        role="ASSISTANT",
        content=answer_content,
        model=answered_by,
        prompt_tokens=result.prompt_tokens if (result.prompt_tokens or result.completion_tokens) else tokens_used,
        completion_tokens=result.completion_tokens,
        context_reference={"sources": result.sources, "facts": json.loads(json.dumps(context["active_facts"], default=str))},
        response_metadata={"intent": resolved_intent, "provider_status": result.provider_status,
                           "provider_model": result.model, "requested_model": model_name,
                           "mode": result.mode, "rounds": result.rounds,
                           "tools": [s["tool"] for s in result.sources]},
    )

    # Update conversation last activity
    conversation.updated_at = now
    conversation.save(update_fields=["updated_at"])

    return {
        "conversation_id": conversation.id,
        "message_id": assistant_msg.id,
        "answer": answer_content,
        "grounding_facts": context["active_facts"],
        "open_issues": context["open_issues"],
        "tokens_used": tokens_used,
        "model_name": answered_by,
        "provider_status": result.provider_status,
        "mode": result.mode,
        "sources": result.sources,
    }
