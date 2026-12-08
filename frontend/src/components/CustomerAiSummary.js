'use client'

import React, { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { Button, Banner, SourceBadge, UnavailableState } from '@/components/ui'
import { clientApi } from '@/lib/clientApi'
import { aiSourceKind } from '@/lib/ai/source'

/** On-demand, advisory AI summary of one customer; nothing is written to the customer record. */
export function CustomerAiSummary({ businessId, customerId, capability }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  useEffect(() => {
    setResult(null)
    setError('')
  }, [customerId])

  if (capability?.status !== 'AVAILABLE') {
    return (
      <UnavailableState
        owner="AI Intelligence"
        reason={capability?.reason || 'No AI provider is configured on the server.'}
      />
    )
  }

  const generate = async () => {
    setBusy(true)
    setError('')
    try {
      setResult(
        await clientApi(`businesses/${businessId}/ai/summarization/customer`, {
          method: 'POST',
          body: { customer_id: Number(customerId) },
        }),
      )
    } catch (err) {
      setError(err.detail || err.message || 'The summary could not be generated.')
    } finally {
      setBusy(false)
    }
  }

  const kind = result ? aiSourceKind(result.model_name) : null
  return (
    <div className="stack-sm">
      <Button variant="secondary" size="sm" icon={Sparkles} loading={busy} disabled={busy} onClick={generate}>
        {result ? 'Regenerate summary' : 'Generate summary'}
      </Button>
      {error && (
        <Banner variant="danger">
          <span>{error}</span>
        </Banner>
      )}
      {result && (
        <div className="stack-sm">
          <SourceBadge kind={kind} detail={result.model_name} size="sm" />
          <p className="text-body" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
            {result.summary}
          </p>
          <span className="text-caption text-muted">
            Based on {result.basis?.orders ?? 0} orders, {result.basis?.conversations ?? 0} conversations and{' '}
            {result.basis?.website_sessions ?? 0} website sessions. Advisory only — contact details are not sent to
            the AI provider.
          </span>
        </div>
      )}
    </div>
  )
}

export default CustomerAiSummary
