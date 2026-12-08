import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { websiteAnalyticsPanels } from '../src/lib/growth/websiteAnalytics.js'

test('website analytics panels format server blocks and keep unavailable reasons', () => {
  const p = websiteAnalyticsPanels({
    traffic_source_performance: {
      status: 'AVAILABLE', window_days: 30, currency: 'BDT',
      channels: [{ source: 'facebook', medium: 'paid', campaign: 'winter', sessions: 4, conversions: 1, conversion_rate: 0.25, purchase_value: 900 }],
    },
    conversion_funnel: { status: 'AVAILABLE', window_days: 30, sessions: 4, steps: [{ step: 'PURCHASE', label: 'Purchased', sessions: 1, share_of_sessions: 0.25 }] },
    cart_abandonment: { status: 'AVAILABLE', sessions_started: 2, sessions_abandoned: 1, rate: 0.5 },
    checkout_dropoff: { status: 'UNAVAILABLE', owner: 'Business Intelligence', reason: 'No session reached begin checkout in the window.' },
    landing_page_performance: { status: 'AVAILABLE', pages: [{ key: '/', sessions: 4, conversions: 1, conversion_rate: 0.25, avg_duration_seconds: 90 }] },
    device_performance: { status: 'AVAILABLE', devices: [] },
    experience_analysis: { status: 'AVAILABLE', single_view_rate: 0.5, avg_session_seconds: 62, searches: 3, note: 'n' },
  })
  assert.equal(p.traffic.rows[0].source, 'facebook / paid · winter')
  assert.equal(p.traffic.rows[0].value, 'BDT 900.00')
  assert.equal(p.funnel.rows[0].share, '25.0%')
  assert.deepEqual([p.cart.value, p.cart.subtext], ['50.0%', '1 of 2 carts not purchased'])
  assert.equal(p.checkout.available, false)
  assert.match(p.checkout.reason, /begin checkout/)
  assert.equal(p.landing.rows[0].avgDuration !== '—', true)
  assert.equal(p.experience.searches, 3)
  assert.equal(websiteAnalyticsPanels(undefined).traffic.available, false)
})

test('growth analytics no longer hard-codes provider-contract placeholders', () => {
  const growth = fs.readFileSync(path.resolve('src/components/Growth.js'), 'utf8')
  assert.ok(!growth.includes('Conversion funnel modeling requires an active provider contract'))
  assert.ok(growth.includes('<WebsiteAnalytics website={initialWebsite}'))
})
