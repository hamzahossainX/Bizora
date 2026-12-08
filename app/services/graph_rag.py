"""Graph RAG: retrieve the persisted business graph around one entity as compact, citable triples.

The graph (GraphNode / GraphEdge) is a projection of canonical records maintained by
``rebuild_business_graph`` (run by ``run_intelligence``). Retrieval is bounded (depth, node and
triple limits), tenant scoped, and masks customer identities and message content.
"""

from __future__ import annotations

from collections import Counter
from typing import Any

from django.db.models import Max

from app import models as m

MAX_NODES = 150
MAX_TRIPLES = 60
ENTITY_MODELS = {'CUSTOMER': m.Customer, 'ORDER': m.Order, 'PRODUCT': m.Product, 'CAMPAIGN': m.Campaign}
PROPERTY_KEYS = ('status', 'channel', 'priority', 'provider', 'event_type', 'total_amount', 'currency')


def _resolve(business, entity_type, entity_id, reference):
    model = ENTITY_MODELS[entity_type]
    rows = model.objects.filter(business=business)
    if entity_id is not None:
        if isinstance(entity_id, bool) or not isinstance(entity_id, int) or entity_id < 1:
            return None, 'entity_id must be a positive whole number.'
        return rows.filter(pk=entity_id).first(), None
    if not reference:
        return None, 'Give entity_id or reference.'
    if entity_type == 'ORDER':
        match = rows.filter(order_number__iexact=reference).first() or rows.filter(external_order_id__iexact=reference).first()
    elif entity_type == 'PRODUCT':
        match = rows.filter(sku__iexact=reference).first() or rows.filter(name__icontains=reference).order_by('pk').first()
    elif entity_type == 'CAMPAIGN':
        match = rows.filter(name__icontains=reference).order_by('pk').first()
    else:
        match = rows.filter(display_name__icontains=reference).order_by('pk').first()
    return match, None


def _label(node) -> str:
    from app.services.ai_tools import customer_label

    if node.entity_type == 'CUSTOMER':
        return customer_label(node.entity_id, node.label)
    if node.entity_type in ('MESSAGE', 'WEBSITE_VISITOR'):
        return f'{node.entity_type.replace("_", " ").title()} #{node.entity_id}'
    return node.label or f'{node.entity_type} #{node.entity_id}'


def _describe(node) -> str:
    props = {k: v for k, v in (node.properties or {}).items() if k in PROPERTY_KEYS and v not in (None, '')}
    extra = ', '.join(f'{k}={v}' for k, v in props.items())
    return f'{node.entity_type}:{_label(node)}' + (f' ({extra})' if extra else '')


def explore(business: m.Business, entity_type: str, *, entity_id=None, reference=None, max_depth=2) -> dict[str, Any]:
    from app.business_graph.traversal import traverse_graph

    entity, error = _resolve(business, entity_type, entity_id, reference)
    if error:
        return {'found': False, 'error': error}
    if entity is None:
        return {'found': False, 'note': f'No {entity_type.lower()} matched in this business.'}
    graph_as_of = m.GraphNode.objects.filter(business=business).aggregate(at=Max('updated_at'))['at']
    if not m.GraphNode.objects.filter(business=business, entity_type=entity_type, entity_id=entity.pk).exists():
        return {'found': True, 'entity_type': entity_type, 'entity_id': entity.pk, 'graph_status': 'NOT_IN_GRAPH',
                'graph_as_of': graph_as_of.isoformat() if graph_as_of else None,
                'note': 'The business graph has not been built for this record yet (run_intelligence rebuilds it). '
                        'Use the other data tools instead.'}
    result = traverse_graph(business_id=business.pk, root_entity_type=entity_type, root_entity_id=entity.pk,
                            direction='BIDIRECTIONAL', max_depth=max_depth, max_nodes=MAX_NODES)
    nodes = {node.pk: node for node in result.nodes}
    triples = []
    relationship_counts = Counter()
    for edge in result.edges:
        source, target = nodes.get(edge.source_node_id), nodes.get(edge.target_node_id)
        if source is None or target is None:
            continue
        relationship_counts[edge.relationship_type] += 1
        if len(triples) < MAX_TRIPLES:
            triples.append(f'{_describe(source)} -[{edge.relationship_type}]-> {_describe(target)}')
    root = next((n for n in result.nodes if n.entity_type == entity_type and n.entity_id == entity.pk), None)
    return {'found': True, 'graph_status': 'AVAILABLE', 'root': _describe(root) if root else f'{entity_type}:{entity.pk}',
            'entity_id': entity.pk, 'depth': result.depth_reached,
            'graph_as_of': graph_as_of.isoformat() if graph_as_of else None,
            'nodes_by_type': dict(Counter(n.entity_type for n in result.nodes)),
            'relationships_by_type': dict(relationship_counts),
            'triples': triples, 'truncated': bool(result.truncated or len(triples) < sum(relationship_counts.values()))}
