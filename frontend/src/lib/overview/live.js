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

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function dayLabel(bucket) {
  const [, month, day] = String(bucket).split('-')
  return `${Number(day)} ${SHORT_MONTHS[Number(month) - 1] || ''}`.trim()
}

/**
 * Real order / revenue / audit activity per bucket for the selected reporting period.
 * day → last 24 hours, week & rolling7 → last 7 days, month → this calendar month, rolling30 → 30 days.
 */
export function trendPoints(data, period = 'month') {
  const trends = data?.trends
  if (trends?.status !== 'AVAILABLE') return []
  if (period === 'day') {
    return (trends.hourly || []).map((p) => ({ ...p, date: `${String(p.bucket).slice(11, 16)}` }))
  }
  const daily = trends.daily || []
  let points = daily
  if (period === 'week' || period === 'rolling7') points = daily.slice(-7)
  if (period === 'month' && daily.length) {
    const month = String(daily[daily.length - 1].bucket).slice(0, 7)
    points = daily.filter((p) => String(p.bucket).startsWith(month))
  }
  return points.map((p) => ({ ...p, date: dayLabel(p.bucket) }))
}

export function channelRows(data) {
  const block = data?.channels
  if (block?.status !== 'AVAILABLE') {
    return { available: false, reason: block?.reason || 'No customer touchpoints are recorded yet.', rows: [] }
  }
  return {
    available: true,
    total: block.total,
    rows: (block.channels || []).map((c) => ({
      category: c.label,
      count: c.count,
      value: Math.round(c.share * 1000) / 10,
    })),
  }
}

function countCard(count, noun, emptyText) {
  const n = Number(count) || 0
  return n > 0
    ? { status: 'ACTIVE', statusLabel: 'Recording', desc: `${n.toLocaleString('en-US')} ${noun} recorded.` }
    : { status: 'INACTIVE', statusLabel: 'No data yet', desc: emptyText }
}

/** Per-domain cards built from stored record counts and connections, never assumed "Operational". */
export function domainHealthCards(data) {
  const counts = data?.canonical_counts || {}
  const signals = Object.fromEntries((data?.business_health?.signals || []).map((s) => [s.key, s]))
  const connections = data?.intelligence?.freshness?.connections || []
  const courier = connections.find((c) => /steadfast|courier|pathao|redx/i.test(`${c.source} ${c.name}`))

  const support = countCard(counts.conversations, 'conversations', 'No customer conversations recorded yet.')
  const urgent = signals.open_conversations?.detail?.urgent
  if (support.status === 'ACTIVE' && signals.open_conversations) {
    support.desc += ` ${signals.open_conversations.value} unresolved${urgent ? `, ${urgent} urgent` : ''}.`
    if (urgent) Object.assign(support, { status: 'PENDING', statusLabel: 'Needs attention' })
  }

  const shipments = countCard(counts.shipments, 'shipments', 'No shipments recorded yet.')
  if (!courier) {
    shipments.desc += ' No courier connection is configured; tracking updates are not received automatically.'
  } else if (courier.is_mock || courier.status !== 'CONNECTED') {
    shipments.desc += ` Courier connection "${courier.name}" is ${courier.is_mock ? 'a mock' : courier.status.toLowerCase()}.`
  } else {
    shipments.desc += ` Courier connection "${courier.name}" is live.`
  }

  return [
    { id: 'commerce', name: 'Commerce & Orders', authority: 'Core Ledger (Deterministic)',
      ...countCard(counts.orders, 'orders', 'No orders recorded yet.') },
    { id: 'payments', name: 'Payments & Billing', authority: 'Financial Ledger',
      ...countCard(counts.payments, 'payments', 'No payments recorded yet.') },
    { id: 'support', name: 'Customer Support', authority: 'Support Queue & Triage', ...support },
    { id: 'shipments', name: 'Shipments & Logistics', authority: 'Carrier Dispatch', ...shipments },
    { id: 'identity', name: 'Identity Resolution', authority: 'Customer 360 Engine',
      ...countCard(counts.customers, 'customer profiles', 'No customers recorded yet.') },
  ]
}
