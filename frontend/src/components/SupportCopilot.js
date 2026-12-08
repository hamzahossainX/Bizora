'use client'

import React, { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { Button, Banner, SourceBadge, UnavailableState } from '@/components/ui'
import { clientApi } from '@/lib/clientApi'
import { aiSourceKind } from '@/lib/ai/source'

/**
 * On-demand AI reply draft for the open conversation. The draft is placed in the composer for a
 * human to edit and send; nothing is sent automatically.
 */
export function SupportCopilot({ businessId, conversationId, capability, canWrite, onDraft }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [last, setLast] = useState(null)

  if (capability?.status !== 'AVAILABLE') {
    return (
      <div className="inbox-ai-badge-row">
        <span className="text-caption text-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Sparkles size={12} aria-hidden="true" />
          AI reply drafts unavailable{capability?.reason ? ` · ${capability.reason}` : ''}
        </span>
      </div>
    )
  }

  const requestDraft = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await clientApi(`businesses/${businessId}/ai/support/suggest-reply`, {
        method: 'POST',
        body: { conversation_id: conversationId },
      })
      setLast(res)
      if (res?.suggested_reply && aiSourceKind(res.model_name) === 'ai') onDraft(res.suggested_reply)
    } catch (err) {
      setError(err.detail || err.message || 'The AI draft could not be generated.')
    } finally {
      setBusy(false)
    }
  }

  const kind = last ? aiSourceKind(last.model_name) : null
  return (
    <div className="inbox-ai-badge-row stack-sm">
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        <Button
          variant="outline"
          size="sm"
          icon={Sparkles}
          loading={busy}
          disabled={!canWrite || busy}
          title={!canWrite ? 'Requires Operator role' : 'Draft a reply with AI for you to review'}
          onClick={requestDraft}
        >
          Suggest reply
        </Button>
        <span className="text-caption text-muted">
          {capability.provider}
          {capability.model ? ` · ${capability.model}` : ''} · draft goes to the composer, you review and send
        </span>
        {kind && <SourceBadge kind={kind} detail={last.model_name} size="sm" />}
      </div>
      {kind === 'unavailable' && (
        <Banner variant="warning">
          <span>The AI provider did not answer, so no draft was inserted.</span>
        </Banner>
      )}
      {kind === 'ai' && last?.applied_policies?.length > 0 && (
        <span className="text-caption text-muted">Policies used: {last.applied_policies.join(', ')}</span>
      )}
      {error && (
        <Banner variant="danger">
          <span>{error}</span>
        </Banner>
      )}
    </div>
  )
}

export function PolicyContextCard({ policyContext }) {
  if (policyContext?.status !== 'AVAILABLE') {
    return (
      <UnavailableState
        owner={policyContext?.owner || 'Business Memory & Knowledge'}
        reason={policyContext?.reason || 'No active policies are stored for this business.'}
      />
    )
  }
  return (
    <div className="stack-sm">
      {policyContext.policies.map((policy) => (
        <details key={`${policy.document_type}-${policy.id}`}>
          <summary className="text-body font-semibold">
            {policy.title}
            {policy.version ? <span className="text-caption text-muted"> · v{policy.version}</span> : null}
          </summary>
          <p className="text-caption text-secondary" style={{ whiteSpace: 'pre-wrap', margin: 'var(--space-1) 0 0' }}>
            {policy.excerpt}
          </p>
        </details>
      ))}
    </div>
  )
}

export default SupportCopilot
