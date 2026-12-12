'use client'

import React, { useState, useMemo } from 'react'
import Link from 'next/link'
import SetupChecklist from './SetupChecklist'
import {
  Activity,
  Layers,
  HeartPulse,
  TrendingUp,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  Calendar,
  AlertTriangle,
  ExternalLink,
  Clock,
  Radio,
  Sparkles,
  RefreshCw,
} from 'lucide-react'
import {
  KpiTile,
  DataTable,
  StatusChip,
  SeverityChip,
  EmptyState,
  UnavailableState,
  Button,
} from '@/components/ui'
import { ChartCard, TrendLine, BarCompare } from '@/components/ui/charts'
import { businessPath, MANAGER_ROLES } from '@/lib/catalog'
import { dateTime, relativeTime } from '@/lib/format'
import OverviewEntityDrawer from './OverviewEntityDrawer'
import { overviewEntityRef, overviewEntityTypeLabel } from '@/lib/overview/entities'
import {
  kpiTiles,
  biHealthCard,
  aiHealthCard,
  healthSignals,
  attributionRows,
  trendPoints,
  channelRows,
  domainHealthCards,
} from '@/lib/overview/live'
import { money } from '@/lib/format'

const PERIOD_OPTIONS = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'rolling7', label: 'Rolling 7' },
  { id: 'rolling30', label: 'Rolling 30' },
]

const DOMAIN_MAP = {
  COMMERCE: ['ORDER', 'PAYMENT', 'REFUND', 'PRODUCT', 'SHIPMENT', 'VARIANT'],
  SUPPORT: ['CONVERSATION', 'MESSAGE', 'CALL', 'CALLBACK'],
  IDENTITY: ['CUSTOMER', 'IDENTITY', 'CONTACT', 'TAG'],
}

export default function Overview({
  business = {},
  data,
  queueCount,
  issues = [],
  activeTab = 'overview',
  hideHeading = false,
}) {
  const counts = data?.canonical_counts || {}
  const liveKpis = kpiTiles(data, business?.currency || 'BDT')
  const health = healthSignals(data)
  const attribution = attributionRows(data)
  const aiCard = aiHealthCard(data)
  const [period, setPeriod] = useState('month')
  const [compare, setCompare] = useState(false)
  const [domainFilter, setDomainFilter] = useState('ALL')
  const [openEntity, setOpenEntity] = useState(null)

  const allAudits = data?.recent_activity?.results || []

  // Domain counts for filter chips
  const domainCounts = useMemo(() => {
    let commerce = 0
    let support = 0
    let identity = 0
    let system = 0

    allAudits.forEach((item) => {
      const type = (item.entity_type || '').toUpperCase()
      if (DOMAIN_MAP.COMMERCE.includes(type)) commerce++
      else if (DOMAIN_MAP.SUPPORT.includes(type)) support++
      else if (DOMAIN_MAP.IDENTITY.includes(type)) identity++
      else system++
    })

    return {
      ALL: allAudits.length,
      COMMERCE: commerce,
      SUPPORT: support,
      IDENTITY: identity,
      SYSTEM: system,
    }
  }, [allAudits])

  // Filtered audits for table
  const filteredAudits = useMemo(() => {
    if (domainFilter === 'ALL') return allAudits
    return allAudits.filter((item) => {
      const type = (item.entity_type || '').toUpperCase()
      if (domainFilter === 'COMMERCE') return DOMAIN_MAP.COMMERCE.includes(type)
      if (domainFilter === 'SUPPORT') return DOMAIN_MAP.SUPPORT.includes(type)
      if (domainFilter === 'IDENTITY') return DOMAIN_MAP.IDENTITY.includes(type)
      if (domainFilter === 'SYSTEM') {
        return (
          !DOMAIN_MAP.COMMERCE.includes(type) &&
          !DOMAIN_MAP.SUPPORT.includes(type) &&
          !DOMAIN_MAP.IDENTITY.includes(type)
        )
      }
      return true
    })
  }, [allAudits, domainFilter])

  const renderEntityButton = (rawType, rawId) => {
    const ref = overviewEntityRef(rawType, rawId)
    if (!ref) {
      return <span className="muted">No details</span>
    }
    return (
      <Button
        variant="secondary"
        size="sm"
        aria-label={`Open details for ${overviewEntityTypeLabel(ref.type)} ${ref.id}`}
        onClick={() => setOpenEntity(ref)}
      >
        Details
      </Button>
    )
  }

  // Columns for Audit Log table
  const auditColumns = [
    {
      key: 'action',
      label: 'Action',
      render: (row) => (
        <span className="font-semibold text-body">
          {row.action ? row.action.replace(/_/g, ' ') : 'Event'}
        </span>
      ),
    },
    {
      key: 'entity_type',
      label: 'Target Entity',
      render: (row) => (
        <span className="inline-flex items-center gap-1">
          <span className="text-secondary">{row.entity_type || 'Entity'}</span>
          {row.entity_id ? <span className="font-mono text-caption text-muted">#{row.entity_id}</span> : null}
        </span>
      ),
    },
    {
      key: 'actor',
      label: 'Actor',
      render: (row) => <span className="text-secondary">{row.actor ? `User #${row.actor}` : 'System'}</span>,
    },
    {
      key: 'created_at',
      label: 'Timestamp',
      render: (row) => (
        <span className="tabular-nums text-caption text-secondary" title={row.created_at}>
          {dateTime(row.created_at, business?.timezone)}
        </span>
      ),
    },
    {
      key: 'entity_details',
      label: 'Details',
      render: (row) => renderEntityButton(row.entity_type, row.entity_id),
    },
  ]

  // Real per-bucket orders, order value and audit events from the overview API
  const trendData = useMemo(() => trendPoints(data, period), [data, period])
  const channels = channelRows(data)
  const trendCurrency = data?.trends?.currency || business?.currency || 'BDT'

  const trendSeries = [
    { key: 'orders', name: 'Orders Placed', color: 'var(--chart-1)' },
    { key: 'activity', name: 'Audit Events', color: 'var(--chart-2)' },
  ]

  const trendTableColumns = [
    { key: 'date', label: 'Interval', type: 'text' },
    { key: 'orders', label: 'Orders Placed', type: 'mono', align: 'right' },
    { key: 'activity', label: 'Audit Events', type: 'mono', align: 'right' },
  ]

  const channelTableColumns = [
    { key: 'category', label: 'Channel', type: 'text' },
    { key: 'count', label: 'Records', type: 'mono', align: 'right' },
    { key: 'value', label: 'Share (%)', type: 'mono', align: 'right' },
  ]

  const revenueSeries = [{ key: 'revenue', name: `Order value (${trendCurrency})`, color: 'var(--chart-1)' }]
  const revenueTableColumns = [
    { key: 'date', label: 'Interval', type: 'text' },
    { key: 'orders', label: 'Orders', type: 'mono', align: 'right' },
    { key: 'revenueLabel', label: 'Order value', type: 'mono', align: 'right' },
  ]
  const revenueRows = trendData.map((p) => ({ ...p, revenueLabel: money(p.revenue, trendCurrency) }))
  const hasRevenue = trendData.some((p) => p.revenue > 0)

  const attributionTableColumns = [
    { key: 'category', label: 'Source', type: 'text' },
    { key: 'sessions', label: 'Sessions', type: 'mono', align: 'right' },
    { key: 'conversions', label: 'Conversions', type: 'mono', align: 'right' },
    { key: 'conversion_rate', label: 'Conversion', type: 'mono', align: 'right' },
    { key: 'purchase_value', label: 'Purchase value', type: 'mono', align: 'right' },
  ]

  // Per-domain health definitions
  const DOMAIN_HEALTH = [
    ...domainHealthCards(data),
    {
      id: 'bi',
      name: 'Business Intelligence',
      authority: 'Overview & Monitoring',
      ...biHealthCard(data),
    },
    {
      id: 'ai',
      name: 'AI Advisory Intelligence',
      authority: 'AI Intelligence Service',
      ...aiHealthCard(data),
    },
  ]

  // Columns for Open Business Issues
  const issueColumns = [
    {
      key: 'title',
      label: 'Issue Title',
      render: (row) => (
        <div>
          <span className="font-semibold text-body">{row.title}</span>
          {row.description && (
            <p className="text-caption text-secondary" style={{ margin: 0 }}>
              {row.description}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'severity',
      label: 'Severity',
      render: (row) => <SeverityChip severity={row.severity} size="sm" />,
    },
    {
      key: 'rule_key',
      label: 'Rule Key',
      type: 'mono',
    },
    {
      key: 'subject_entity_type',
      label: 'Target',
      render: (row) => (
        <span className="font-mono text-caption text-secondary">
          {row.subject_entity_type} #{row.subject_entity_id}
        </span>
      ),
    },
    {
      key: 'detected_at',
      label: 'Detected',
      render: (row) => (
        <span className="tabular-nums text-caption text-secondary">
          {dateTime(row.detected_at, business?.timezone)}
        </span>
      ),
    },
    {
      key: 'subject_details',
      label: 'Details',
      render: (row) => renderEntityButton(row.subject_entity_type, row.subject_entity_id),
    },
  ]

  return (
    <div className="overview-container stack-lg">
      {!hideHeading && (
        <div className="page-heading">
          <div>
            <p className="page-context">Business overview</p>
            <h1>Overview</h1>
            <p>
              Stored activity for {business?.name || 'this business'}. Counts are all time unless stated
              otherwise.
            </p>
          </div>
          <span className="count-chip">
            {business?.currency} · {business?.timezone}
          </span>
        </div>
      )}

      {/* Overview Reporting Controls Bar */}
      <section className="overview-controls-bar" aria-label="Reporting controls">
        <p className="overview-controls-info">
          <span>Authoritative ledger records as of today.</span>
          {compare && <span className="text-primary font-semibold"> · Comparison mode active</span>}
        </p>

        <div className="overview-controls-actions">
          <div className="period-controls" role="group" aria-label="Reporting period">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`period-btn ${period === opt.id ? 'is-active' : ''}`}
                aria-pressed={period === opt.id}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setCompare((prev) => !prev)}
            className={`period-compare-btn ${compare ? 'is-active' : ''}`}
            aria-pressed={compare}
            aria-label="Toggle period comparison"
          >
            <CheckCircle2 size={14} aria-hidden="true" style={{ opacity: compare ? 1 : 0.4 }} />
            <span>Compare</span>
          </button>
        </div>
      </section>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="stack-lg">
          {/* Section: Core Entity Counts */}
          <section aria-labelledby="core-counts-title" className="stack-sm">
            <div className="section-title-wrap">
              <h2 id="core-counts-title" className="section-title">
                Authoritative Record Counts
              </h2>
              <p className="section-desc">
                Canonical entities stored in the deterministic PostgreSQL database.
              </p>
            </div>

            <div className="grid-kpi">
              <KpiTile title="Orders" value={counts.orders} subtext="Canonical records · all time" />
              <KpiTile title="Customers" value={counts.customers} subtext="Registered customer entities" />
              <KpiTile title="Payments" value={counts.payments} subtext="Settled payment ledger entries" />
              <KpiTile
                title="Open Cases"
                value={queueCount ?? counts.conversations}
                subtext="Active support queue conversations"
              />
              <KpiTile title="Shipments" value={counts.shipments} subtext="Carrier delivery consignments" />
              <KpiTile title="Calls" value={counts.calls} subtext="Recorded telephony sessions" />
            </div>
          </section>

          {/* Section: Executive KPIs (calm UNAVAILABLE state naming owner and reason) */}
          <section aria-labelledby="executive-kpis-title" className="stack-sm">
            <div className="section-title-wrap">
              <h2 id="executive-kpis-title" className="section-title">
                Executive KPIs & Analytics
              </h2>
              <p className="section-desc">
                Latest calculated business metrics from the intelligence pipeline.
              </p>
            </div>

            <div className="grid-kpi">
              {liveKpis.map(({ key, ...tile }) => (
                <KpiTile key={key} {...tile} />
              ))}
            </div>
          </section>

          {/* Section: Main Activity Feed + Aside Operations Snapshot */}
          <div className="grid-main-aside">
            {/* Main Column: Recent Activity Feed */}
            <section className="surface card-padding stack-sm" aria-labelledby="activity-feed-title">
              <div className="section-header">
                <div>
                  <h2 id="activity-feed-title" className="section-title">
                    Recent Activity Feed
                  </h2>
                  <p className="section-desc">Authoritative domain audit log, newest events first.</p>
                </div>
              </div>

              {/* Domain Filter Chips */}
              <div className="domain-filter-group" role="group" aria-label="Filter activity by domain">
                {[
                  { id: 'ALL', label: 'All', count: domainCounts.ALL },
                  { id: 'COMMERCE', label: 'Commerce', count: domainCounts.COMMERCE },
                  { id: 'SUPPORT', label: 'Support', count: domainCounts.SUPPORT },
                  { id: 'IDENTITY', label: 'Identity', count: domainCounts.IDENTITY },
                  { id: 'SYSTEM', label: 'System', count: domainCounts.SYSTEM },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDomainFilter(item.id)}
                    className={`domain-chip-btn ${domainFilter === item.id ? 'is-active' : ''}`}
                    aria-pressed={domainFilter === item.id}
                  >
                    <span>{item.label}</span>
                    <span className="domain-chip-count">({item.count})</span>
                  </button>
                ))}
              </div>

              {/* Activity Table */}
              <DataTable
                columns={auditColumns}
                rows={filteredAudits}
                businessId={business.id}
                emptyTitle="No activity found"
                emptyDescription={`No recent audit events recorded for the ${domainFilter.toLowerCase()} domain.`}
                openInDrawer={false}
              />
            </section>

            {/* Aside Column: Operations Snapshot + AI Governance */}
            <div className="stack">
              <section className="surface card-padding stack-sm" aria-labelledby="ops-snapshot-title">
                <div className="section-header">
                  <div>
                    <h2 id="ops-snapshot-title" className="section-title">
                      Operations Snapshot
                    </h2>
                    <p className="section-desc">Auxiliary canonical records</p>
                  </div>
                </div>

                <dl className="snapshot-list">
                  <div>
                    <dt>Campaigns</dt>
                    <dd>{counts.campaigns ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Website Sessions</dt>
                    <dd>{counts.sessions ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Catalog Products</dt>
                    <dd>{counts.products ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Voice Telephony Calls</dt>
                    <dd>{counts.calls ?? '—'}</dd>
                  </div>
                </dl>

                <div
                  className="stack-sm"
                  style={{ borderTop: '1px solid var(--color-border)', paddingTop: 'var(--space-3)' }}
                >
                  <Link
                    className="button button-outline"
                    href={businessPath(business.id, 'support/queue')}
                    style={{ width: '100%', justifyContent: 'space-between' }}
                  >
                    <span>Support Queue</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                  <Link
                    className="button button-outline"
                    href={businessPath(business.id, 'commerce/orders')}
                    style={{ width: '100%', justifyContent: 'space-between' }}
                  >
                    <span>Orders Ledger</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                  <Link
                    className="button button-outline"
                    href={businessPath(business.id, 'customers')}
                    style={{ width: '100%', justifyContent: 'space-between' }}
                  >
                    <span>Customer 360</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              </section>

              {/* AI Governance Advisory Block */}
              <section className="surface card-padding stack-sm" aria-labelledby="ai-gov-title">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <StatusChip status={aiCard.status} label={aiCard.statusLabel} size="sm" />
                  <span className="text-caption text-muted">AI Advisory</span>
                </div>
                <div>
                  <h3
                    id="ai-gov-title"
                    className="section-title"
                    style={{ fontSize: 'var(--text-card-title)' }}
                  >
                    Human Review Required
                  </h3>
                  <p className="section-desc" style={{ marginTop: 'var(--space-1)' }}>
                    Suggestions do not establish business facts or execute provider actions without explicit
                    human approval.
                  </p>
                </div>
                <Link
                  className="button button-secondary"
                  href={businessPath(business.id, 'ai')}
                  style={{ width: '100%', justifyContent: 'center' }}
                >
                  <span>Open AI Studio</span>
                </Link>
              </section>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: TRENDS */}
      {activeTab === 'trends' && (
        <div className="stack-lg">
          <div className="section-title-wrap">
            <h2 className="section-title">Operational Trends &amp; Channel Metrics</h2>
            <p className="section-desc">
              Multi-channel performance over the {period} period. Currency: {business?.currency || 'BDT'}.
            </p>
          </div>

          <div className="grid-2">
            {/* Chart 1: Order & Activity Volume */}
            <ChartCard
              title="Order & Activity Volume"
              subtitle={`Orders placed and audited changes per interval (${data?.trends?.timezone || business?.timezone || 'local time'}).`}
              tableData={trendData}
              tableColumns={trendTableColumns}
            >
              <TrendLine
                data={trendData}
                series={trendSeries}
                ariaLabel="Operational orders and activity trend"
              />
            </ChartCard>

            {/* Chart 2: Channel Touchpoint Breakdown */}
            {channels.available ? (
              <ChartCard
                title="Touchpoint & Channel Distribution"
                subtitle={`Share of ${channels.total} recorded conversations, calls and website sessions (all time).`}
                tableData={channels.rows}
                tableColumns={channelTableColumns}
              >
                <BarCompare
                  data={channels.rows}
                  xKey="category"
                  yKey="value"
                  valueFormatter={(val) => `${val}%`}
                  ariaLabel="Channel touchpoint distribution bar chart"
                />
              </ChartCard>
            ) : (
              <ChartCard
                title="Touchpoint & Channel Distribution"
                subtitle="Share of recorded conversations, calls and website sessions."
                unavailable={true}
                unavailableReason={channels.reason}
              />
            )}

            {/* Chart 3: Order value over time (gross margin needs product costs, which are not recorded) */}
            {hasRevenue ? (
              <ChartCard
                title="Order Value"
                subtitle={data?.trends?.revenue_rule || 'Order totals per interval.'}
                tableData={revenueRows}
                tableColumns={revenueTableColumns}
              >
                <TrendLine data={trendData} series={revenueSeries} ariaLabel="Order value over time" />
              </ChartCard>
            ) : (
              <ChartCard
                title="Order Value"
                subtitle="Order totals per interval."
                unavailable={true}
                unavailableReason="No revenue-eligible orders were placed in this period."
              />
            )}

            {/* Chart 4: Traffic source attribution (observed sessions) */}
            {attribution.available ? (
              <ChartCard
                title="Traffic Source Attribution"
                subtitle={`Website sessions per source over the last ${attribution.windowDays} days.`}
                tableData={attribution.rows}
                tableColumns={attributionTableColumns}
              >
                <BarCompare
                  data={attribution.rows}
                  xKey="category"
                  yKey="value"
                  valueFormatter={(val) => `${val} sessions`}
                  ariaLabel="Website sessions by traffic source"
                />
              </ChartCard>
            ) : (
              <ChartCard
                title="Traffic Source Attribution"
                subtitle="Website sessions, conversions and purchase value per source."
                unavailable={true}
                unavailableReason={attribution.reason}
              />
            )}
          </div>
        </div>
      )}

      {/* TAB 3: HEALTH */}
      {activeTab === 'health' && (
        <div className="stack-lg">
          {/* Live business health signals (deterministic roll-up from the backend) */}
          {health.overall && (
            <section aria-labelledby="live-health-title" className="stack-sm">
              <div className="section-title-wrap">
                <h2 id="live-health-title" className="section-title">
                  Business Health
                </h2>
                <p className="section-desc">
                  Calculated from stored issues, conversations, shipments, integrations and AI setup.
                </p>
              </div>
              <div className="grid-2">
                {health.signals.map((signal) => (
                  <div key={signal.key} className="health-domain-card">
                    <div className="health-domain-header">
                      <div>
                        <h3 className="health-domain-title">{signal.label}</h3>
                        <span className="health-domain-authority">
                          {signal.key === 'metrics' && signal.value
                            ? dateTime(signal.value, business?.timezone)
                            : (signal.value ?? '—')}
                        </span>
                      </div>
                      <StatusChip status={signal.tone} label={signal.level} size="sm" />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Subsystems Health Grid */}
          <section aria-labelledby="subsystem-health-title" className="stack-sm">
            <div className="section-title-wrap">
              <h2 id="subsystem-health-title" className="section-title">
                Subsystem Operational Health
              </h2>
              <p className="section-desc">
                Live status and authoritative data contracts across all nine business domains.
              </p>
            </div>

            <div className="grid-2">
              {DOMAIN_HEALTH.map((domain) => (
                <div key={domain.id} className="health-domain-card">
                  <div className="health-domain-header">
                    <div>
                      <h3 className="health-domain-title">{domain.name}</h3>
                      <span className="health-domain-authority">Authority: {domain.authority}</span>
                    </div>
                    <StatusChip status={domain.status} label={domain.statusLabel} size="sm" />
                  </div>
                  <p className="health-domain-desc">{domain.desc}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Open Business Issues Section */}
          <section aria-labelledby="open-issues-title" className="stack-sm">
            <div
              className="section-title-wrap"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
            >
              <div>
                <h2 id="open-issues-title" className="section-title">
                  Open Business Issues
                </h2>
                <p className="section-desc">
                  Automated integrity alerts, fulfillment warnings, and orphaned records.
                </p>
              </div>
              <span className="count-chip">
                {issues.length} {issues.length === 1 ? 'issue' : 'issues'}
              </span>
            </div>

            {issues && issues.length > 0 ? (
              <div className="surface card-padding">
                <DataTable
                  columns={issueColumns}
                  rows={issues}
                  businessId={business.id}
                  emptyTitle="No issues detected"
                  openInDrawer={false}
                />
              </div>
            ) : (
              <div className="surface card-padding">
                <EmptyState
                  title="All systems healthy"
                  description="No open business issues or data integrity anomalies detected for this business."
                />
              </div>
            )}
          </section>
        </div>
      )}

      <OverviewEntityDrawer
        businessId={business?.id}
        entity={openEntity}
        timezone={business?.timezone}
        onClose={() => setOpenEntity(null)}
      />
    </div>
  )
}
