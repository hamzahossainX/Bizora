import { money } from '../format/money.js'
import { percent } from '../format/text.js'
import { duration } from '../format/dateTime.js'

/**
 * Display rows for Growth > Website > Analytics from the website-performance API blocks.
 * Each panel is { available, reason, ... } so an UNAVAILABLE block shows the server's reason.
 */
function panel(block, build) {
  if (!block || block.status !== 'AVAILABLE') {
    return { available: false, owner: block?.owner || 'Business Intelligence', reason: block?.reason || 'Not enough recorded data yet.' }
  }
  return { available: true, windowDays: block.window_days, ...build(block) }
}

const breakdownRows = (rows = []) =>
  rows.map((r) => ({
    id: r.key,
    key: r.key,
    sessions: r.sessions,
    conversions: r.conversions,
    conversionRate: percent(r.conversion_rate),
    avgDuration: duration(r.avg_duration_seconds),
  }))

export function websiteAnalyticsPanels(website) {
  return {
    traffic: panel(website?.traffic_source_performance, (b) => ({
      rows: (b.channels || []).map((c, i) => ({
        id: `${c.source}-${c.medium}-${c.campaign || ''}-${i}`,
        source: c.campaign ? `${c.source} / ${c.medium} · ${c.campaign}` : `${c.source} / ${c.medium}`,
        sessions: c.sessions,
        conversions: c.conversions,
        conversionRate: percent(c.conversion_rate),
        value: money(c.purchase_value, b.currency),
      })),
    })),
    funnel: panel(website?.conversion_funnel, (b) => ({
      sessions: b.sessions,
      rows: (b.steps || []).map((s) => ({ id: s.step, label: s.label, sessions: s.sessions, share: percent(s.share_of_sessions) })),
    })),
    cart: panel(website?.cart_abandonment, (b) => ({
      value: percent(b.rate),
      subtext: `${b.sessions_abandoned} of ${b.sessions_started} carts not purchased`,
    })),
    checkout: panel(website?.checkout_dropoff, (b) => ({
      value: percent(b.rate),
      subtext: `${b.sessions_abandoned} of ${b.sessions_started} checkouts not completed`,
    })),
    landing: panel(website?.landing_page_performance, (b) => ({ rows: breakdownRows(b.pages) })),
    devices: panel(website?.device_performance, (b) => ({ rows: breakdownRows(b.devices) })),
    experience: panel(website?.experience_analysis, (b) => ({
      singleViewRate: percent(b.single_view_rate),
      avgSession: duration(b.avg_session_seconds),
      searches: b.searches,
      note: b.note,
    })),
  }
}
