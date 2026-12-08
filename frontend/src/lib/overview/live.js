import { money } from '../format/money.js'
import { percent } from '../format/text.js'

/**
 * Pure helpers that turn the overview API's live status blocks (kpis, business_health,
 * intelligence.ai_answers / attribution_analysis / freshness) into display props.
 * When the backend reports a block as UNAVAILABLE, its own reason is shown instead of a value.
 */

export const HEADLINE_TILES = [
  { key: 'bi.metric.revenue_gross', title: 'Gross Revenue' },
  { key: 'bi.metric.revenue_net', title: 'Net Revenue' },
  { key: 'bi.metric.sales_average_order_value', title: 'Average Order Value' },
  { key: 'bi.metric.delivery_success_rate', title: 'Delivery Success' },
  { key: 'bi.metric.website_cart_abandonment_rate', title: 'Cart Abandonment' },
]

const PERIOD_LABELS = {
  MONTH: 'This month',
  WEEK: 'This week',
  DAY: 'Today',
  ROLLING_7: 'Last 7 days',
  ROLLING_30: 'Last 30 days',
}

export function formatMetricValue(kpi, fallbackCurrency = 'BDT') {
  if (!kpi || kpi.value === null || kpi.value === undefined) return '—'
  switch (kpi.unit) {
    case 'CURRENCY':
      return money(kpi.value, kpi.currency || fallbackCurrency)
    case 'RATIO':
      return percent(kpi.value)
    default:
      return Number(kpi.value).toLocaleString('en-US', { maximumFractionDigits: 2 })
  }
}

export function kpiTiles(data, currency = 'BDT') {
  const block = data?.kpis
  const byKey = new Map((block?.results || []).map((kpi) => [kpi.key, kpi]))
  return HEADLINE_TILES.map(({ key, title }) => {
    const kpi = byKey.get(key)
    if (!kpi) {
      return {
        key,
        title,
        isUnavailable: true,
        unavailableOwner: block?.owner || 'Business Intelligence',
        unavailableReason:
          block?.status === 'UNAVAILABLE' && block?.reason
            ? block.reason
            : 'This metric has not been calculated for this business yet.',
      }
    }
    return {
      key,
      title,
      value: formatMetricValue(kpi, currency),
      subtext: `${PERIOD_LABELS[kpi.period_type] || kpi.period_type} · calculated metric`,
    }
  })
}

export function biHealthCard(data) {
  const block = data?.kpis
  if (block?.status === 'AVAILABLE') {
    return {
      status: 'ACTIVE',
      statusLabel: 'Operational',
      desc: `${block.results.length} headline metrics calculated from canonical records.`,
    }
  }
  return {
    status: 'UNAVAILABLE',
    statusLabel: 'No metrics yet',
    desc: block?.reason || 'Business metrics have not been calculated yet.',
  }
}

export function aiHealthCard(data) {
  const ai = data?.intelligence?.ai_answers
  if (ai?.status === 'AVAILABLE') {
    const provider = ai.model ? `${ai.provider} · ${ai.model}` : ai.provider
    return {
      status: 'ACTIVE',
      statusLabel: 'Connected',
      desc: `AI provider ${provider} is configured. Suggestions are generated on demand and need human approval.`,
    }
  }
  return {
    status: 'UNAVAILABLE',
    statusLabel: 'Not configured',
    desc: ai?.reason || 'No AI provider is configured on the server.',
  }
}

const SIGNAL_TONE = { OK: 'ACTIVE', ATTENTION: 'PENDING', INFO: 'INACTIVE' }

export function healthSignals(data) {
  const health = data?.business_health
  if (health?.status !== 'AVAILABLE') return { overall: null, signals: [] }
  return {
    overall: health.overall,
    signals: (health.signals || []).map((signal) => ({
      ...signal,
      tone: SIGNAL_TONE[signal.level] || 'INACTIVE',
    })),
  }
}

export function attributionRows(data) {
  const block = data?.intelligence?.attribution_analysis
  if (block?.status !== 'AVAILABLE') {
    return { available: false, reason: block?.reason || 'Attribution data is not available.', rows: [] }
  }
  return {
    available: true,
    windowDays: block.window_days,
    rows: (block.channels || []).map((channel) => ({
      category: channel.campaign ? `${channel.source} / ${channel.campaign}` : `${channel.source} / ${channel.medium}`,
      sessions: channel.sessions,
      conversions: channel.conversions,
      conversion_rate: percent(channel.conversion_rate),
      purchase_value: money(channel.purchase_value, block.currency),
      value: channel.sessions,
    })),
  }
}
