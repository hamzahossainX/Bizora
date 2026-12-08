'use client'

import React from 'react'
import { DataTable, KpiTile, UnavailableState } from '@/components/ui'
import { websiteAnalyticsPanels } from '@/lib/growth/websiteAnalytics'

function Section({ title, panel, children }) {
  return (
    <section className="surface card-padding stack-sm">
      <h3 className="section-title">{title}</h3>
      {panel.available ? children : <UnavailableState owner={panel.owner} reason={panel.reason} />}
    </section>
  )
}

const breakdownColumns = (label) => [
  { key: 'key', label, render: (row) => <span className="font-mono">{row.key}</span> },
  { key: 'sessions', label: 'Sessions', align: 'right' },
  { key: 'conversions', label: 'Conversions', align: 'right' },
  { key: 'conversionRate', label: 'Conversion', align: 'right' },
  { key: 'avgDuration', label: 'Avg. time', align: 'right' },
]

/** Growth > Website > Analytics, calculated by the server from recorded sessions and events. */
export default function WebsiteAnalytics({ website, businessId }) {
  const p = websiteAnalyticsPanels(website)
  const table = (rows, columns, empty) => (
    <DataTable rows={rows} columns={columns} businessId={businessId} openInDrawer={false} emptyTitle={empty} />
  )
  return (
    <div className="stack section-gap">
      <p className="section-desc">
        Calculated from recorded website sessions and events over the last {p.funnel.windowDays || p.traffic.windowDays || 30} days.
      </p>
      <div className="grid-kpi">
        <KpiTile title="Cart abandonment" value={p.cart.available ? p.cart.value : undefined} subtext={p.cart.subtext}
          isUnavailable={!p.cart.available} unavailableOwner={p.cart.owner} unavailableReason={p.cart.reason} />
        <KpiTile title="Checkout drop-off" value={p.checkout.available ? p.checkout.value : undefined} subtext={p.checkout.subtext}
          isUnavailable={!p.checkout.available} unavailableOwner={p.checkout.owner} unavailableReason={p.checkout.reason} />
        <KpiTile title="Single-view sessions" value={p.experience.available ? p.experience.singleViewRate : undefined}
          subtext={p.experience.note} isUnavailable={!p.experience.available}
          unavailableOwner={p.experience.owner} unavailableReason={p.experience.reason} />
        <KpiTile title="Avg. session" value={p.experience.available ? p.experience.avgSession : undefined}
          subtext={p.experience.available ? `${p.experience.searches} searches` : undefined}
          isUnavailable={!p.experience.available} unavailableOwner={p.experience.owner} unavailableReason={p.experience.reason} />
      </div>
      <div className="grid-2">
        <Section title="Traffic source performance" panel={p.traffic}>
          {table(p.traffic.rows, [
            { key: 'source', label: 'Source' },
            { key: 'sessions', label: 'Sessions', align: 'right' },
            { key: 'conversions', label: 'Conversions', align: 'right' },
            { key: 'conversionRate', label: 'Conversion', align: 'right' },
            { key: 'value', label: 'Purchase value', align: 'right' },
          ], 'No sessions')}
        </Section>
        <Section title="Conversion funnel" panel={p.funnel}>
          {table(p.funnel.rows, [
            { key: 'label', label: 'Step' },
            { key: 'sessions', label: 'Sessions', align: 'right' },
            { key: 'share', label: 'Of all sessions', align: 'right' },
          ], 'No funnel data')}
        </Section>
        <Section title="Landing pages" panel={p.landing}>
          {table(p.landing.rows, breakdownColumns('Landing page'), 'No landing pages')}
        </Section>
        <Section title="Devices" panel={p.devices}>
          {table(p.devices.rows, breakdownColumns('Device'), 'No device data')}
        </Section>
      </div>
    </div>
  )
}
