'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, Circle } from 'lucide-react'
import { clientApi } from '@/lib/clientApi'
import { Badge } from '@/components/ui'

export default function SetupChecklist({ businessId, productCount = 0 }) {
  const [status, setStatus] = useState({
    hasProducts: productCount > 0,
    pageConnected: false,
    publishGranted: false,
    marketingOn: false,
    hasDrafts: false,
  })

  useEffect(() => {
    if (!businessId) return
    let cancelled = false
    Promise.all([
      clientApi(`businesses/${businessId}/integrations/messenger/status`).catch(() => null),
      clientApi(`businesses/${businessId}/settings/features`).catch(() => null),
      clientApi(`businesses/${businessId}/marketing/drafts`).catch(() => null),
    ]).then(([msg, feat, drafts]) => {
      if (cancelled) return
      const mkt = (feat?.modules || []).find((m) => m.module_key === 'marketing_drafts')
      setStatus({
        hasProducts: productCount > 0,
        pageConnected: Boolean(msg?.connected),
        publishGranted: Boolean(msg?.connected && (!msg?.missing_publish_scopes || msg.missing_publish_scopes.length === 0)),
        marketingOn: Boolean(mkt?.enabled),
        hasDrafts: (drafts?.count || 0) > 0,
      })
    })
    return () => {
      cancelled = true
    }
  }, [businessId, productCount])

  const steps = [
    { key: 'hasProducts', label: '1. Add products', href: `/business/${businessId}/commerce` },
    { key: 'pageConnected', label: '2. Connect a Facebook Page', href: `/business/${businessId}/admin/integrations` },
    { key: 'publishGranted', label: '3. Grant publishing permission', href: `/business/${businessId}/admin/integrations` },
    { key: 'marketingOn', label: '4. Turn on Marketing', href: `/business/${businessId}/admin/integrations` },
    { key: 'hasDrafts', label: '5. Generate first draft', href: `/business/${businessId}/growth` },
  ]

  const doneCount = steps.filter((s) => status[s.key]).length

  return (
    <div className="card stack-sm" style={{ padding: 'var(--space-4)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 className="text-section font-semibold" style={{ margin: 0 }}>
          Workspace Setup
        </h3>
        <Badge variant={doneCount === steps.length ? 'success' : 'neutral'}>
          {doneCount} / {steps.length} complete
        </Badge>
      </div>
      <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
        {steps.map((step) => {
          const done = status[step.key]
          return (
            <Link
              key={step.key}
              href={step.href}
              className={`badge ${done ? 'badge-success' : 'badge-outline'}`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '6px 10px', textDecoration: 'none' }}
            >
              {done ? <CheckCircle2 size={14} /> : <Circle size={14} />}
              <span>{step.label}</span>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
