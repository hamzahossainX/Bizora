"""Retrieval over a business's own knowledge: structured memories (policies) and document chunks.

Document chunks use hybrid retrieval (pgvector similarity + keyword ranking fused with RRF) when an
embedding provider is configured, and keyword ranking otherwise. Results carry stable references
(``memory:<id>`` / ``chunk:<id>``) so answers can cite them.
"""

from __future__ import annotations

import logging
import re
from typing import Any

from django.db.models import Q

from app import models as m

logger = logging.getLogger(__name__)
EXCERPT_CHARS = 700


def _terms(query: str) -> list[str]:
    return [t for t in re.findall(r'\w+', query.lower()) if len(t) > 2][:12]


def _memory_hits(business, query, limit):
    terms = _terms(query)
    memories = m.BusinessMemory.objects.filter(business=business, is_active=True)
    if terms:
        match = Q()
        for term in terms:
            match |= Q(content__icontains=term) | Q(memory_type__icontains=term)
        memories = memories.filter(match)
    hits = []
    for memory in memories.order_by('-updated_at', '-id')[:50]:
        text = f"{memory.memory_type} {memory.content}".lower()
        score = sum(text.count(term) for term in terms) if terms else 0
        hits.append((score, memory))
    hits.sort(key=lambda pair: (-pair[0], -pair[1].pk))
    return [{'reference': f'memory:{mem.pk}', 'kind': 'POLICY_OR_MEMORY', 'type': mem.memory_type,
             'title': (mem.metadata or {}).get('title') or mem.memory_type.replace('_', ' ').title(),
             'version': mem.version, 'excerpt': (mem.content or '')[:EXCERPT_CHARS], 'score': score}
            for score, mem in hits[:limit]]


def _chunk_hits(business, query, limit):
    from app.services import embedding_gateway
    from app.services.hybrid_retrieval import hybrid_retrieval

    query_vector, mode = None, 'keyword'
    model = embedding_gateway.embedding_model()
    if model and m.KnowledgeEmbedding.objects.filter(business=business, model=model).exists():
        try:
            query_vector = embedding_gateway.embed_texts([query], timeout_seconds=10)[0]
            mode = 'hybrid'
        except embedding_gateway.EmbeddingUnavailable as exc:
            logger.warning('Query embedding failed; using keyword retrieval: %s', exc)
    items = hybrid_retrieval(business=business, query=query, query_vector=query_vector, top_k=limit,
                             vector_model=model if query_vector else None)
    return mode, [{'reference': f'chunk:{item.chunk_id}', 'kind': 'DOCUMENT', 'title': item.document_title,
                   'version': item.version, 'excerpt': item.content[:EXCERPT_CHARS],
                   'score': round(item.rrf_score, 5)} for item in items]


def search_business_knowledge(business: m.Business, query: str, top_k: int = 5) -> dict[str, Any]:
    memories = _memory_hits(business, query, top_k)
    mode, chunks = _chunk_hits(business, query, top_k)
    results = (memories + chunks)[: top_k * 2]
    return {'query': query, 'retrieval': mode, 'results': results,
            'note': None if results else 'No stored policy or document matched. The business has not recorded this.'}
