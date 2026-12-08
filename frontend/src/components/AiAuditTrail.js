'use client'

import React, { useEffect, useState } from 'react'
import { DataTable, StatusChip, UnavailableState, EmptyState } from '@/components/ui'
import { clientApi } from '@/lib/clientApi'
import { dateTime, enumLabel } from '@/lib/format'

const KIND_LABELS = {
  AI_INTERACTION: 'AI interaction',
  ACTION_LIFECYCLE: 'Action lifecycle',
  HUMAN_REVIEW: 'Human review',
}

/** Read-only AI audit trail: interactions with the provider and human reviews of AI actions. */
export function AiAuditTrail({ businessId, timezone }) {
  const [state, setState] = useState({ loading: true, error: '', rows: [], truncated: false })

  useEffect(() => {
    let active = true
    setState((prev) => ({ ...prev, loading: true, error: '' }))
    clientApi(`businesses/${businessId}/ai/audit`)
      .then((data) => {
        if (active) setState({ loading: false, error: '', rows: data?.results || [], truncated: Boolean(data?.truncated) })
      })
      .catch((err) => {
        if (active) setState({ loading: false, error: err.detail || err.message || 'The AI audit trail could not be loaded.', rows: [], truncated: false })
      })
    return () => {
      active = false
    }
  }, [businessId])

  if (state.error) return <UnavailableState owner="AI Intelligence" reason={state.error} />
  if (!state.loading && state.rows.length === 0) {
    return <EmptyState title="No AI activity yet" description="AI answers, drafts, summaries and reviews will be listed here." />
  }

  const columns = [
    { key: 'occurred_at', label: 'When', render: (row) => dateTime(row.occurred_at, timezone) || '—' },
    {
      key: 'kind',
      label: 'Event',
      render: (row) => (
        <span>
          <span className="font-semibold">{KIND_LABELS[row.kind] || row.kind}</span> · {enumLabel(row.type)}
        </span>
      ),
    },
    { key: 'title', label: 'Detail', render: (row) => row.title || '—' },
    {
      key: 'model',
      label: 'Model',
      render: (row) =>
        row.model ? (
          <StatusChip status={row.model === 'fallback' ? 'UNAVAILABLE' : 'ACTIVE'} label={row.model} size="sm" />
        ) : (
          '—'
        ),
    },
    { key: 'tokens', label: 'Tokens', align: 'right', render: (row) => (row.tokens != null ? <span className="font-mono">{row.tokens}</span> : '—') },
    { key: 'actor', label: 'By', render: (row) => (row.actor_id ? `User #${row.actor_id}` : 'System') },
    { key: 'excerpt', label: 'Output / reason', render: (row) => (row.excerpt ? <span title={row.excerpt}>{row.excerpt.slice(0, 120)}</span> : '—') },
  ]

  return (
    <div className="stack-sm">
      <DataTable columns={columns} rows={state.rows} businessId={businessId} openInDrawer={false} isLoading={state.loading}
        emptyTitle="No AI activity yet" />
      {state.truncated && <span className="text-caption text-muted">Showing the latest 100 events.</span>}
    </div>
  )
}

export default AiAuditTrail
