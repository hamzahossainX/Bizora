"""Server-only embedding provider gateway (OpenAI-compatible ``/embeddings`` API).

Configure any provider that speaks the OpenAI embeddings format (OpenAI, Azure OpenAI proxy,
Jina, Mistral, Together, a self-hosted TEI/Ollama/vLLM endpoint, ...):

    BIZORA_EMBEDDING_URL        full URL, e.g. https://api.openai.com/v1/embeddings
    BIZORA_EMBEDDING_API_KEY    bearer token (optional for self-hosted endpoints)
    BIZORA_EMBEDDING_MODEL      model name sent to the provider and stored with each vector
    BIZORA_EMBEDDING_DIMENSIONS optional; requested size and enforced length

Without configuration retrieval stays keyword-only; nothing is faked.
"""

from __future__ import annotations

import json
import math
import os
import urllib.error
import urllib.request
from typing import Any

MAX_BATCH = 64
MAX_INPUT_CHARS = 8000


class EmbeddingUnavailable(RuntimeError):
    """Raised when no embedding provider is configured or the provider failed."""


def embedding_config() -> dict[str, Any] | None:
    url = os.environ.get('BIZORA_EMBEDDING_URL', '').strip()
    model = os.environ.get('BIZORA_EMBEDDING_MODEL', '').strip()
    if not url or not model:
        return None
    dims = os.environ.get('BIZORA_EMBEDDING_DIMENSIONS', '').strip()
    return {'url': url, 'model': model, 'api_key': os.environ.get('BIZORA_EMBEDDING_API_KEY', '').strip(),
            'dimensions': int(dims) if dims.isdigit() and int(dims) > 0 else None}


def is_configured() -> bool:
    return embedding_config() is not None


def embedding_model() -> str | None:
    config = embedding_config()
    return config['model'] if config else None


def _post(config, inputs, timeout_seconds):
    body: dict[str, Any] = {'model': config['model'], 'input': inputs}
    if config['dimensions']:
        body['dimensions'] = config['dimensions']
    headers = {'Content-Type': 'application/json', 'User-Agent': 'Bizora/1.0'}
    if config['api_key']:
        headers['Authorization'] = f"Bearer {config['api_key']}"
    request = urllib.request.Request(config['url'], data=json.dumps(body).encode(), headers=headers, method='POST')
    try:
        with urllib.request.urlopen(request, timeout=max(1, timeout_seconds)) as response:
            return json.loads(response.read().decode())
    except urllib.error.HTTPError as exc:
        raise EmbeddingUnavailable(f'Embedding provider returned HTTP {exc.code}') from None
    except (urllib.error.URLError, TimeoutError, ValueError) as exc:
        raise EmbeddingUnavailable(f'Embedding request failed ({type(exc).__name__})') from None


def _vectors(payload, expected_count, dimensions):
    data = payload.get('data') if isinstance(payload, dict) else None
    if not isinstance(data, list) or len(data) != expected_count:
        raise EmbeddingUnavailable('Embedding provider returned an unexpected number of vectors')
    ordered = sorted(data, key=lambda row: row.get('index', 0) if isinstance(row, dict) else 0)
    vectors = []
    for row in ordered:
        vector = row.get('embedding') if isinstance(row, dict) else None
        if (not isinstance(vector, list) or not vector
                or any(isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) for v in vector)):
            raise EmbeddingUnavailable('Embedding provider returned an invalid vector')
        if dimensions and len(vector) != dimensions:
            raise EmbeddingUnavailable(f'Embedding provider returned {len(vector)} dimensions, expected {dimensions}')
        vectors.append([float(v) for v in vector])
    return vectors


def embed_texts(texts: list[str], *, timeout_seconds: int = 30) -> list[list[float]]:
    """Embed texts in bounded batches. Raises EmbeddingUnavailable; never returns fake vectors."""
    config = embedding_config()
    if config is None:
        raise EmbeddingUnavailable('No embedding provider is configured')
    cleaned = [(t or '').strip()[:MAX_INPUT_CHARS] or ' ' for t in texts]
    vectors: list[list[float]] = []
    for start in range(0, len(cleaned), MAX_BATCH):
        batch = cleaned[start:start + MAX_BATCH]
        vectors.extend(_vectors(_post(config, batch, timeout_seconds), len(batch), config['dimensions']))
    return vectors
