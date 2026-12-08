"""Embed knowledge chunks with the configured provider (see embedding_gateway)."""

from __future__ import annotations

from typing import Any

from app import models as m
from app.services import embedding_gateway
from app.services.hybrid_retrieval import generate_or_store_embedding

BATCH = 32


def pending_chunks(business, model):
    return (m.KnowledgeChunk.objects.filter(business=business,
                                            knowledge_document__status__in=['READY', 'PUBLISHED'])
            .exclude(knowledgeembedding__model=model).order_by('pk'))


def index_business_knowledge(business: m.Business, *, limit: int = 2000) -> dict[str, Any]:
    """Embed up to ``limit`` chunks lacking a vector for the current model. Idempotent and resumable."""
    model = embedding_gateway.embedding_model()
    if model is None:
        return {'model': None, 'embedded': 0, 'pending': 0, 'error': 'No embedding provider is configured'}
    config = embedding_gateway.embedding_config()
    chunks = list(pending_chunks(business, model)[:limit])
    embedded = 0
    error = None
    for start in range(0, len(chunks), BATCH):
        batch = chunks[start:start + BATCH]
        try:
            vectors = embedding_gateway.embed_texts([c.content for c in batch])
        except embedding_gateway.EmbeddingUnavailable as exc:
            error = str(exc)
            break
        for chunk, vector in zip(batch, vectors):
            generate_or_store_embedding(chunk, vector, model_name=model, expected_dimensions=config['dimensions'])
            embedded += 1
    return {'model': model, 'embedded': embedded, 'pending': pending_chunks(business, model).count(), 'error': error}
