"""Server-only LLM provider gateway with bounded Groq key failover."""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from typing import Any


GROQ_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions"
DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b"


MAX_RETRY_AFTER_SECONDS = 8


class ProviderRateLimited(RuntimeError):
    """Every configured key is rate limited; ``retry_after`` is the provider's hint in seconds."""

    def __init__(self, retry_after: int | None):
        self.retry_after = retry_after
        super().__init__(f"Groq rate limit reached{f'; retry after {retry_after}s' if retry_after else ''}")


def _retry_after(exc: urllib.error.HTTPError) -> int | None:
    try:
        value = float((exc.headers or {}).get("retry-after") or "")
    except (TypeError, ValueError):
        return None
    return max(1, int(value + 0.999))


def _open_with_rate_limit(request, timeout_seconds):
    """urlopen that honours short Retry-After hints on HTTP 429 (total wait bounded) before giving up."""
    waited = 0
    while True:
        try:
            return urllib.request.urlopen(request, timeout=max(1, timeout_seconds))
        except urllib.error.HTTPError as exc:
            if exc.code != 429:
                raise
            wait = _retry_after(exc)
            if wait is None or waited + wait > MAX_RETRY_AFTER_SECONDS:
                raise
            time.sleep(wait)
            waited += wait


def _groq_api_keys() -> list[str]:
    """Return unique configured keys without logging or persisting them."""
    configured = os.environ.get("GROQ_API_KEYS", "").split(",")
    configured.append(os.environ.get("GROQ_API_KEY", ""))
    keys: list[str] = []
    for value in configured:
        key = value.strip()
        if key and key not in keys:
            keys.append(key)
    return keys


def _positive_int_env(name: str, default: int, maximum: int) -> int:
    try:
        value = int(os.environ.get(name, default))
    except (TypeError, ValueError):
        value = default
    return min(max(value, 1), maximum)


def _groq_payload(prompt: str) -> dict[str, Any]:
    return {
        "model": os.environ.get("GROQ_MODEL", DEFAULT_GROQ_MODEL).strip() or DEFAULT_GROQ_MODEL,
        "messages": [
            {
                "role": "system",
                "content": (
                    "You are Bizora Business Brain. Follow the supplied business context and "
                    "instructions exactly. Give concise, evidence-grounded answers in the user's "
                    "language. Never invent business facts, amounts, policies, or completed actions. "
                    "When verified evidence is missing, say so explicitly."
                ),
            },
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.2,
        "max_completion_tokens": _positive_int_env("GROQ_MAX_OUTPUT_TOKENS", 800, 8192),
    }


def _parse_groq_response(payload: Any) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise TypeError("Groq returned an invalid response envelope")
    choices = payload.get("choices")
    if not isinstance(choices, list) or not choices:
        raise TypeError("Groq returned no response choices")
    first = choices[0]
    message = first.get("message") if isinstance(first, dict) else None
    content = message.get("content") if isinstance(message, dict) else None
    if not isinstance(content, str) or not content.strip():
        reasoning = message.get("reasoning") if isinstance(message, dict) else None
        if isinstance(reasoning, str) and reasoning.strip():
            content = reasoning
        else:
            raise TypeError("Groq returned no text content")
    usage = payload.get("usage") if isinstance(payload.get("usage"), dict) else {}
    return {
        "content": content.strip(),
        "model": str(payload.get("model") or DEFAULT_GROQ_MODEL),
        "prompt_tokens": int(usage.get("prompt_tokens", 0) or 0),
        "completion_tokens": int(usage.get("completion_tokens", 0) or 0),
        "tokens_used": int(usage.get("total_tokens", 0) or 0),
        "provider": "groq",
        "provider_status": "ok",
    }


def _call_groq(prompt: str, timeout_seconds: int) -> dict[str, Any]:
    keys = _groq_api_keys()
    if not keys:
        raise RuntimeError("Groq is not configured")

    request_body = json.dumps(_groq_payload(prompt)).encode()
    last_error = "Groq request failed"
    rate_limited, retry_hint = False, None
    for key in keys:
        request = urllib.request.Request(
            GROQ_CHAT_COMPLETIONS_URL,
            data=request_body,
            headers={
                "Authorization": f"Bearer {key}",
                "Content-Type": "application/json",
                "User-Agent": "Bizora/1.0",
            },
            method="POST",
        )
        try:
            with _open_with_rate_limit(request, timeout_seconds) as response:
                return _parse_groq_response(json.loads(response.read().decode()))
        except urllib.error.HTTPError as exc:
            last_error = f"Groq returned HTTP {exc.code}"
            if exc.code == 429:
                rate_limited, retry_hint = True, _retry_after(exc)
        except (urllib.error.URLError, TimeoutError, ValueError, TypeError) as exc:
            last_error = f"Groq request failed ({type(exc).__name__})"
    if rate_limited:
        raise ProviderRateLimited(retry_hint)
    raise RuntimeError(last_error)


def _call_generic_gateway(prompt: str, business_id: int, timeout_seconds: int) -> dict[str, Any]:
    endpoint = os.environ.get("BIZORA_LLM_URL", "").strip()
    if not endpoint:
        raise RuntimeError("No AI provider is configured")
    request = urllib.request.Request(
        endpoint,
        data=json.dumps({"prompt": prompt, "business_id": business_id}).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=max(1, timeout_seconds)) as response:
        payload = json.loads(response.read().decode())
    if not isinstance(payload, dict) or not isinstance(payload.get("content"), str):
        raise TypeError("LLM gateway returned an invalid response")
    return payload | {"provider_status": "ok"}


def execute_llm(
    *,
    prompt: str,
    business_id: int,
    timeout_seconds: int,
    fallback_response: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Call Groq when configured, otherwise preserve the existing gateway contract."""
    fallback = fallback_response or {"content": "AI provider unavailable; no conclusion is available."}
    has_provider = bool(_groq_api_keys() or os.environ.get("BIZORA_LLM_URL", "").strip())
    if not has_provider:
        return {**fallback, "provider_status": "unavailable", "model": "fallback"}
    try:
        if _groq_api_keys():
            return _call_groq(prompt, timeout_seconds)
        return _call_generic_gateway(prompt, business_id, timeout_seconds)
    except ProviderRateLimited as exc:
        return {**fallback, "provider_status": "rate_limited", "provider_error": str(exc),
                "retry_after": exc.retry_after, "model": "fallback"}
    except Exception as exc:  # noqa: BLE001 - external provider failure is contained
        return {
            **fallback,
            "provider_status": "error",
            "provider_error": str(exc),
            "model": "fallback",
        }


class ProviderToolError(RuntimeError):
    """The provider rejected a tool-calling turn (e.g. a malformed tool call); callers fall back."""


def tool_calling_available() -> bool:
    """Function calling is supported on the Groq (OpenAI-compatible) path only."""
    return bool(_groq_api_keys())


def chat_with_tools(
    *,
    messages: list[dict[str, Any]],
    tools: list[dict[str, Any]],
    timeout_seconds: int,
    tool_choice: str = "auto",
) -> dict[str, Any]:
    """One Groq chat-completions turn with function calling.

    Returns {"message": {"role", "content", "tool_calls"}, "model", "prompt_tokens",
    "completion_tokens", "tokens_used"}. Raises ProviderToolError when the provider rejects the
    tool turn and RuntimeError for transport/availability failures. Keys are never logged.
    """
    keys = _groq_api_keys()
    if not keys:
        raise RuntimeError("Groq is not configured")
    body: dict[str, Any] = {
        "model": os.environ.get("GROQ_MODEL", DEFAULT_GROQ_MODEL).strip() or DEFAULT_GROQ_MODEL,
        "messages": messages,
        "temperature": 0.1,
        "max_completion_tokens": _positive_int_env("GROQ_MAX_OUTPUT_TOKENS", 800, 8192),
    }
    if tools:
        body["tools"] = tools
        body["tool_choice"] = tool_choice
    request_body = json.dumps(body).encode()
    last_error = "Groq request failed"
    rate_limited, retry_hint = False, None
    for key in keys:
        request = urllib.request.Request(
            GROQ_CHAT_COMPLETIONS_URL,
            data=request_body,
            headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json", "User-Agent": "Bizora/1.0"},
            method="POST",
        )
        try:
            with _open_with_rate_limit(request, timeout_seconds) as response:
                payload = json.loads(response.read().decode())
        except urllib.error.HTTPError as exc:
            if exc.code == 429:
                rate_limited, retry_hint, last_error = True, _retry_after(exc), "Groq returned HTTP 429"
                continue
            code = None
            try:
                code = (json.loads(exc.read().decode()).get("error") or {}).get("code")
            except Exception:  # noqa: BLE001 - error bodies are best effort
                code = None
            if exc.code == 400:
                raise ProviderToolError(f"Groq rejected the tool turn ({code or 'HTTP 400'})") from None
            last_error = f"Groq returned HTTP {exc.code}"
            continue
        except (urllib.error.URLError, TimeoutError, ValueError) as exc:
            last_error = f"Groq request failed ({type(exc).__name__})"
            continue
        choices = payload.get("choices") if isinstance(payload, dict) else None
        if not isinstance(choices, list) or not choices or not isinstance(choices[0].get("message"), dict):
            raise RuntimeError("Groq returned no response choices")
        message = choices[0]["message"]
        usage = payload.get("usage") if isinstance(payload.get("usage"), dict) else {}
        return {
            "message": {
                "role": "assistant",
                "content": message.get("content") if isinstance(message.get("content"), str) else None,
                "tool_calls": message.get("tool_calls") if isinstance(message.get("tool_calls"), list) else [],
            },
            "model": str(payload.get("model") or body["model"]),
            "prompt_tokens": int(usage.get("prompt_tokens", 0) or 0),
            "completion_tokens": int(usage.get("completion_tokens", 0) or 0),
            "tokens_used": int(usage.get("total_tokens", 0) or 0),
        }
    if rate_limited:
        raise ProviderRateLimited(retry_hint)
    raise RuntimeError(last_error)
