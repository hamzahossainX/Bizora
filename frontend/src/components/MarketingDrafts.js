'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { clientApi } from '@/lib/clientApi'
import { Banner, Button, Drawer, EmptyState, Textarea } from '@/components/ui'

const STATUS_FILTERS = ['ALL', 'draft', 'needs_attention', 'approved', 'published', 'rejected', 'failed']

export default function MarketingDrafts({ businessId, role }) {
  const [drafts, setDrafts] = useState([])
  const [jobsRunning, setJobsRunning] = useState(false)
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [selectedDraft, setSelectedDraft] = useState(null)
  const [editCaption, setEditCaption] = useState('')

  const canManage = role === 'OWNER' || role === 'MANAGER'

  const loadDrafts = useCallback(async () => {
    if (!businessId) return
    try {
      const qs = statusFilter !== 'ALL' ? `?status=${encodeURIComponent(statusFilter)}` : ''
      const res = await clientApi(`businesses/${businessId}/marketing/drafts${qs}`)
      setDrafts(res?.results || [])
      setJobsRunning(Boolean(res?.jobs_running))
      setError('')
    } catch (err) {
      setError(err?.message || 'Failed to load marketing drafts.')
    } finally {
      setLoading(false)
    }
  }, [businessId, statusFilter])

  useEffect(() => {
    loadDrafts()
  }, [loadDrafts])

  useEffect(() => {
    if (!jobsRunning) return
    const timer = setInterval(loadDrafts, 3000)
    return () => clearInterval(timer)
  }, [jobsRunning, loadDrafts])

  const handleGenerate = async () => {
    setBusy(true)
    setError('')
    try {
      await clientApi(`businesses/${businessId}/marketing/drafts/generate`, {
        method: 'POST',
        body: { count: 3 },
      })
      await loadDrafts()
    } catch (err) {
      setError(err?.message || 'Failed to generate drafts.')
    } finally {
      setBusy(false)
    }
  }

  const handleAction = async (draftId, body) => {
    setBusy(true)
    setError('')
    try {
      const updated = await clientApi(`businesses/${businessId}/marketing/drafts/${draftId}`, {
        method: 'PATCH',
        body,
      })
      setSelectedDraft(updated)
      setEditCaption(updated.caption || '')
      await loadDrafts()
    } catch (err) {
      setError(err?.message || 'Action failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleApprove = async (draftId, override = false) => {
    setBusy(true)
    setError('')
    try {
      const res = await clientApi(`businesses/${businessId}/marketing/drafts/${draftId}/approve`, {
        method: 'POST',
        body: { override },
      })
      if (res?.draft) setSelectedDraft(res.draft)
      await loadDrafts()
    } catch (err) {
      setError(err?.message || 'Approval failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card stack-md" style={{ padding: 'var(--space-4)', marginTop: 'var(--space-4)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div>
          <h3 className="text-section font-semibold" style={{ margin: 0 }}>
            AI Marketing Drafts
          </h3>
          <p className="text-caption text-secondary" style={{ margin: 0 }}>
            Rule-scored product posts with generated captions &amp; creatives. Nothing publishes without approval.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <Button variant="secondary" size="sm" onClick={loadDrafts} disabled={loading}>
            Refresh
          </Button>
          {canManage && (
            <Button variant="primary" size="sm" onClick={handleGenerate} loading={busy}>
              Generate drafts now
            </Button>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        {STATUS_FILTERS.map((st) => (
          <button
            key={st}
            type="button"
            className={`badge ${statusFilter === st ? 'badge-primary' : 'badge-outline'}`}
            style={{ cursor: 'pointer' }}
            onClick={() => setStatusFilter(st)}
          >
            {st}
          </button>
        ))}
      </div>

      {error && (
        <Banner variant="danger" title="Marketing Drafts Error">
          {error}
        </Banner>
      )}

      {drafts.length === 0 ? (
        <EmptyState
          title="No marketing drafts"
          description="Click Generate drafts now to score products and create reviewable drafts."
        />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 'var(--space-3)' }}>
          {drafts.map((d) => (
            <div
              key={d.id}
              className="card"
              style={{ padding: 'var(--space-3)', cursor: 'pointer' }}
              onClick={() => {
                setSelectedDraft(d)
                setEditCaption(d.caption || '')
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <span className="font-semibold text-body truncate">{d.product_name}</span>
                <span className={`badge ${d.status === 'published' ? 'badge-success' : d.status === 'needs_attention' ? 'badge-warning' : 'badge-outline'}`}>
                  {d.status}
                </span>
              </div>
              <div className="text-caption text-secondary" style={{ marginBottom: '6px' }}>
                {d.kind.toUpperCase()} · Score: {d.score} · ৳{d.product_price}
              </div>
              <p className="text-caption" style={{ margin: 0, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                {d.caption}
              </p>
            </div>
          ))}
        </div>
      )}

      <Drawer
        isOpen={Boolean(selectedDraft)}
        onClose={() => setSelectedDraft(null)}
        title={selectedDraft ? `Draft #${selectedDraft.id} · ${selectedDraft.product_name}` : 'Draft'}
      >
        {selectedDraft && (
          <div className="stack-md">
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <span className="badge badge-outline">{selectedDraft.status}</span>
              <span className="text-caption font-mono">Score: {selectedDraft.score}</span>
            </div>

            {selectedDraft.media_url && (
              selectedDraft.media_type === 'video/mp4' ? (
                <video
                  src={`/api/backend${selectedDraft.media_url.replace(/^\/api/, '')}`}
                  controls
                  style={{ width: '100%', borderRadius: '8px', maxHeight: '320px' }}
                />
              ) : (
                <img
                  src={`/api/backend${selectedDraft.media_url.replace(/^\/api/, '')}`}
                  alt={selectedDraft.product_name}
                  style={{ width: '100%', borderRadius: '8px', maxHeight: '320px', objectFit: 'contain' }}
                />
              )
            )}

            <div>
              <div className="text-caption font-semibold">Why this product</div>
              <ul className="text-caption text-secondary" style={{ margin: '4px 0', paddingLeft: '16px' }}>
                {(selectedDraft.reasons || []).map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>

            {selectedDraft.quality_checks?.failures?.length > 0 && (
              <Banner variant="warning" title="Quality checks">
                {selectedDraft.quality_checks.failures.join(' · ')}
              </Banner>
            )}

            <div>
              <div className="text-caption font-semibold" style={{ marginBottom: '4px' }}>Caption</div>
              <Textarea
                rows={4}
                value={editCaption}
                onChange={(e) => setEditCaption(e.target.value)}
                aria-label="Draft caption"
              />
            </div>

            {canManage && (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <Button variant="secondary" size="sm" loading={busy} onClick={() => handleAction(selectedDraft.id, { caption: editCaption })}>
                  Save Caption
                </Button>
                <Button variant="secondary" size="sm" loading={busy} onClick={() => handleAction(selectedDraft.id, { action: 'regenerate' })}>
                  Regenerate
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  loading={busy}
                  onClick={() => handleApprove(selectedDraft.id, selectedDraft.status === 'needs_attention')}
                >
                  Approve &amp; Publish
                </Button>
                <Button variant="danger" size="sm" loading={busy} onClick={() => handleAction(selectedDraft.id, { action: 'reject' })}>
                  Reject
                </Button>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  )
}
