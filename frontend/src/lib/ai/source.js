/** Badge kind for an AI response: the gateway reports model "fallback" when no provider answered. */
export function aiSourceKind(modelName) {
  return !modelName || modelName === 'fallback' ? 'unavailable' : 'ai'
}

const TOOL_LABELS = {
  business_overview: 'Business overview & KPIs',
  sales_summary: 'Sales summary',
  top_products: 'Top products',
  product_lookup: 'Product lookup',
  delivery_summary: 'Delivery summary',
  support_summary: 'Support summary',
  marketing_summary: 'Marketing & website',
  customer_lookup: 'Customer profile',
  order_lookup: 'Order lookup',
  facts_and_issues: 'Verified facts & issues',
  search_knowledge: 'Knowledge base',
  explore_relationships: 'Business graph',
}

const MODE_LABELS = {
  tool_calling: 'Answered from live data (tool calling)',
  pre_retrieval: 'Answered from pre-fetched live data',
  fallback: 'No AI answer; data was retrieved only',
}

function describeArguments(args) {
  if (!args || typeof args !== 'object') return ''
  return Object.entries(args)
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(([key, value]) => `${key.replace(/_/g, ' ')}: ${value}`)
    .join(' · ')
}

/** Rows for the "Sources" list of an assistant answer: [{id, label, detail, ok}]. */
export function answerSources(sources) {
  if (!Array.isArray(sources)) return []
  return sources
    .filter((source) => source && source.id && source.tool)
    .map((source) => ({
      id: source.id,
      label: TOOL_LABELS[source.tool] || source.tool,
      detail: source.ok === false ? source.error || 'Could not be retrieved' : describeArguments(source.arguments),
      ok: source.ok !== false,
    }))
}

export function answerModeLabel(mode) {
  return MODE_LABELS[mode] || null
}
