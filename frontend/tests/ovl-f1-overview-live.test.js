import test from 'node:test'
import assert from 'node:assert/strict'
import {
  kpiTiles,
  formatMetricValue,
  biHealthCard,
  aiHealthCard,
  healthSignals,
  attributionRows,
} from '../src/lib/overview/live.js'

const kpi = (key, unit, value) => ({ key, unit, value, currency: 'BDT', period_type: 'MONTH' })

test('kpi tiles show calculated metrics and the backend reason for missing ones', () => {
  const tiles = kpiTiles({
    kpis: {
      status: 'AVAILABLE',
      owner: 'Business Intelligence',
      results: [kpi('bi.metric.revenue_gross', 'CURRENCY', 4735.5), kpi('bi.metric.delivery_success_rate', 'RATIO', 0.769231)],
    },
  })
  const byKey = Object.fromEntries(tiles.map((t) => [t.key, t]))
  assert.equal(byKey['bi.metric.revenue_gross'].value, 'BDT 4,735.50')
  assert.equal(byKey['bi.metric.revenue_gross'].subtext, 'This month · calculated metric')
  assert.equal(byKey['bi.metric.delivery_success_rate'].value, '76.9%')
  assert.equal(byKey['bi.metric.revenue_net'].isUnavailable, true)
})

test('kpi tiles are unavailable with the server reason when no metrics exist', () => {
  const tiles = kpiTiles({ kpis: { status: 'UNAVAILABLE', owner: 'Business Intelligence', reason: 'Run run_intelligence.', results: [] } })
  assert.ok(tiles.every((t) => t.isUnavailable && t.unavailableReason === 'Run run_intelligence.'))
  assert.ok(kpiTiles(undefined).every((t) => t.isUnavailable))
})

test('metric values format by unit', () => {
  assert.equal(formatMetricValue(kpi('x', 'ORDERS', 22)), '22')
  assert.equal(formatMetricValue(null), '—')
})

test('health cards follow live AI and BI status', () => {
  assert.equal(biHealthCard({ kpis: { status: 'AVAILABLE', results: [{}, {}] } }).status, 'ACTIVE')
  assert.equal(biHealthCard({}).status, 'UNAVAILABLE')
  const ai = aiHealthCard({ intelligence: { ai_answers: { status: 'AVAILABLE', provider: 'groq', model: 'm' } } })
  assert.equal(ai.statusLabel, 'Connected')
  assert.match(ai.desc, /groq · m/)
  const off = aiHealthCard({ intelligence: { ai_answers: { status: 'UNAVAILABLE', reason: 'Set GROQ_API_KEY' } } })
  assert.equal(off.desc, 'Set GROQ_API_KEY')
})

test('health signals and attribution rows', () => {
  const health = healthSignals({ business_health: { status: 'AVAILABLE', overall: 'ATTENTION', signals: [{ key: 'a', level: 'ATTENTION' }] } })
  assert.equal(health.overall, 'ATTENTION')
  assert.equal(health.signals[0].tone, 'PENDING')
  assert.deepEqual(healthSignals({}), { overall: null, signals: [] })
  const attribution = attributionRows({
    intelligence: {
      attribution_analysis: {
        status: 'AVAILABLE', window_days: 30, currency: 'BDT',
        channels: [{ source: 'facebook', medium: 'paid', campaign: 'winter-sale', sessions: 7, conversions: 7, conversion_rate: 1, purchase_value: 3129 }],
      },
    },
  })
  assert.equal(attribution.rows[0].category, 'facebook / winter-sale')
  assert.equal(attribution.rows[0].purchase_value, 'BDT 3,129.00')
  assert.equal(attributionRows({}).available, false)
})

import { trendPoints, channelRows, domainHealthCards } from '../src/lib/overview/live.js'

const trendData = {
  trends: {
    status: 'AVAILABLE',
    daily: Array.from({ length: 30 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 10, 10 + i))
      return { bucket: d.toISOString().slice(0, 10), orders: i, revenue: i * 10, activity: 1 }
    }),
    hourly: [{ bucket: '2026-12-09T13:00', orders: 2, revenue: 5, activity: 3 }],
  },
}

test('trend points come from the server series for each period', () => {
  assert.equal(trendPoints(trendData, 'rolling30').length, 30)
  assert.equal(trendPoints(trendData, 'week').length, 7)
  assert.equal(trendPoints(trendData, 'rolling7').at(-1).orders, 29)
  const month = trendPoints(trendData, 'month')
  assert.ok(month.every((p) => p.bucket.startsWith('2026-12')))
  assert.equal(month[0].date, '1 Dec')
  assert.deepEqual(trendPoints(trendData, 'day').map((p) => p.date), ['13:00'])
  assert.deepEqual(trendPoints({}, 'month'), [])
})

test('channel rows use recorded shares', () => {
  const rows = channelRows({ channels: { status: 'AVAILABLE', total: 4, channels: [{ label: 'WhatsApp', count: 3, share: 0.75 }] } })
  assert.deepEqual(rows.rows[0], { category: 'WhatsApp', count: 3, value: 75 })
  assert.equal(channelRows({ channels: { status: 'UNAVAILABLE', reason: 'none' } }).reason, 'none')
})

test('domain cards reflect counts and courier connection instead of fixed Operational', () => {
  const cards = domainHealthCards({
    canonical_counts: { orders: 5, payments: 0, conversations: 3, shipments: 2, customers: 4 },
    business_health: { signals: [{ key: 'open_conversations', value: 2, detail: { urgent: 1 } }] },
    intelligence: { freshness: { connections: [{ source: 'storefront', name: 'Shop', status: 'CONNECTED', is_mock: false }] } },
  })
  const byId = Object.fromEntries(cards.map((c) => [c.id, c]))
  assert.equal(byId.commerce.status, 'ACTIVE')
  assert.equal(byId.payments.status, 'INACTIVE')
  assert.equal(byId.support.statusLabel, 'Needs attention')
  assert.match(byId.shipments.desc, /No courier connection is configured/)
  const live = domainHealthCards({
    canonical_counts: { shipments: 1 },
    intelligence: { freshness: { connections: [{ source: 'steadfast', name: 'Steadfast', status: 'CONNECTED', is_mock: true }] } },
  })
  assert.match(live.find((c) => c.id === 'shipments').desc, /is a mock/)
})
