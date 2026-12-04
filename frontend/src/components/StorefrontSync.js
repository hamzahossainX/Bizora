'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Store } from 'lucide-react'
import {
  Button,
  CopyableCode,
  DataTable,
  EmptyState,
  KpiTile,
  Skeleton,
  StatusChip,
  UnavailableState,
} from './ui'
import { clientApi } from '../lib/clientApi'
import { dateTime, enumLabel } from '../lib/format/index.js'

/**
 * Live connection & webhook delivery status for the Karughor Storefront integration.
 * Reads GET /api/backend/businesses/<businessId>/integrations/storefront/status.
 */
export default function StorefrontSync({ businessId }) {
  const [statusData, setStatusData] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState(null)

  const loadStatus = useCallback(async () => {
    if (!businessId) return
    setIsLoading(true)
    setError(null)
    try {
      const data = await clientApi(`businesses/${businessId}/integrations/storefront/status`)
      setStatusData(data)
    } catch (err) {
      setError(err?.detail || err?.message || 'Unable to load storefront sync status.')
    } finally {
      setIsLoading(false)
    }
  }, [businessId])

  useEffect(() => {
    loadStatus()
  }, [loadStatus])

  if (isLoading && !statusData) {
    return (
      <div className="stack section-gap">
        <div className="kpi-grid">
          <KpiTile title="Storefront" isLoading />
          <KpiTile title="Last Sync" isLoading />
          <KpiTile title="Recent Sync Logs" isLoading />
        </div>
        <Skeleton variant="rectangular" height={220} />
      </div>
    )
  }

  if (error && !statusData) {
    return (
      <UnavailableState
        owner="Integrations & Sync"
        reason={error}
        action={
          <Button variant="secondary" onClick={loadStatus} icon={RefreshCw}>
            Retry
          </Button>
        }
      />
    )
  }

  if (!statusData?.connected) {
    return (
      <UnavailableState
        owner="Karughor Storefront"
        reason="Storefront webhook sync is not connected yet. Configure BIZORA_WEBHOOK_URL and BIZORA_WEBHOOK_SECRET in your storefront backend environment to start receiving signed events."
        action={
          <Button variant="secondary" onClick={loadStatus} icon={RefreshCw} loading={isLoading}>
            Refresh
          </Button>
        }
      />
    )
  }

  const recentLogs = Array.isArray(statusData.recent_logs) ? statusData.recent_logs : []

  return (
    <div className="stack section-gap">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 'var(--space-3)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
          <Store size={18} className="text-secondary" aria-hidden="true" />
          <h3 className="text-section font-semibold">{statusData.store_name || 'Karughor'}</h3>
          <StatusChip status={statusData.status || 'CONNECTED'} size="sm" />
          {statusData.external_account_id && <CopyableCode value={statusData.external_account_id} />}
        </div>
        <Button variant="secondary" size="sm" onClick={loadStatus} icon={RefreshCw} loading={isLoading}>
          Refresh
        </Button>
      </div>

      <div className="kpi-grid">
        <KpiTile
          title="Storefront"
          value={statusData.store_name || 'Karughor'}
          subtext={statusData.external_account_id || 'Primary storefront'}
        />
        <KpiTile
          title="Last Sync"
          value={statusData.last_synced_at ? dateTime(statusData.last_synced_at) : '—'}
          subtext="Most recent webhook ingestion"
        />
        <KpiTile
          title="Recent Deliveries"
          value={String(recentLogs.length)}
          subtext="Latest 10 sync log entries"
        />
      </div>

      {recentLogs.length === 0 ? (
        <EmptyState
          title="No sync logs recorded yet"
          description="Signed storefront webhooks will appear here as orders, products, and customers sync into Bizora."
          action={
            <Button variant="secondary" size="sm" onClick={loadStatus} icon={RefreshCw}>
              Refresh
            </Button>
          }
        />
      ) : (
        <DataTable
          rows={recentLogs}
          columns={[
            {
              key: 'entity_type',
              label: 'Entity Type',
              render: (row) => (
                <span className="font-semibold text-body">
                  {row.entity_type ? enumLabel(row.entity_type) : '—'}
                </span>
              ),
            },
            {
              key: 'status',
              label: 'Status',
              render: (row) => <StatusChip status={row.status || 'UNKNOWN'} size="sm" />,
            },
            {
              key: 'records_processed',
              label: 'Records',
              align: 'right',
              render: (row) => (
                <span className="font-mono">
                  {row.records_processed != null ? String(row.records_processed) : '—'}
                </span>
              ),
            },
            {
              key: 'completed_at',
              label: 'Completed At',
              render: (row) => (
                <span className="text-caption">{row.completed_at ? dateTime(row.completed_at) : '—'}</span>
              ),
            },
          ]}
        />
      )}
    </div>
  )
}
