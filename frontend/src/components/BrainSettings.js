'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { clientApi } from '@/lib/clientApi'
import { Banner, Button, ConfirmDialog, Input } from '@/components/ui'

export default function BrainSettings({ businessId, role }) {
  const [modules, setModules] = useState([])
  const [usage, setUsage] = useState(null)
  const [credentials, setCredentials] = useState([])
  const [keyDrafts, setKeyDrafts] = useState({})
  const [keyStatusMsg, setKeyStatusMsg] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [savingKey, setSavingKey] = useState('')
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false)

  const canManage = role === 'OWNER' || role === 'MANAGER'

  const loadData = useCallback(async () => {
    if (!businessId) return
    setLoading(true)
    setError('')
    try {
      const [featRes, usageRes, credRes] = await Promise.all([
        clientApi(`businesses/${businessId}/settings/features`),
        clientApi(`businesses/${businessId}/settings/usage`),
        role === 'OWNER'
          ? clientApi(`businesses/${businessId}/settings/credentials`).catch(() => ({ credentials: [] }))
          : Promise.resolve({ credentials: [] }),
      ])
      setModules(featRes?.modules || [])
      setUsage(usageRes || null)
      setCredentials(credRes?.credentials || [])
    } catch (err) {
      setError(err?.message || 'Failed to load Brain Settings.')
    } finally {
      setLoading(false)
    }
  }, [businessId])

  useEffect(() => {
    loadData()
  }, [loadData])

  const updateModule = async (moduleKey, enabled, config) => {
    setSavingKey(moduleKey)
    setError('')
    try {
      const updated = await clientApi(`businesses/${businessId}/settings/features`, {
        method: 'PATCH',
        body: { module_key: moduleKey, enabled, config },
      })
      setModules((prev) =>
        prev.map((m) => (m.module_key === moduleKey ? { ...m, enabled: updated.enabled, config: updated.config } : m)),
      )
    } catch (err) {
      setError(err?.message || 'Failed to update module settings.')
    } finally {
      setSavingKey('')
    }
  }

  const handleToggle = (mod) => {
    if (mod.module_key === 'publishing' && !mod.enabled) {
      setPublishConfirmOpen(true)
      return
    }
    updateModule(mod.module_key, !mod.enabled, undefined)
  }

  if (!canManage) {
    return (
      <Banner variant="info" title="Manager access required">
        Only workspace Owners and Managers can view or modify Brain Settings.
      </Banner>
    )
  }

  return (
    <div className="stack-md" style={{ marginTop: 'var(--space-4)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div>
          <h3 className="text-section font-semibold" style={{ margin: 0 }}>
            Brain Settings &amp; Autopilot Controls
          </h3>
          <p className="text-caption text-secondary" style={{ margin: 0 }}>
            Per-workspace ON/OFF switches, daily usage caps, and content generation preferences.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={loadData} disabled={loading}>
          Refresh
        </Button>
      </div>

      {error && (
        <Banner variant="danger" title="Brain Settings Error">
          {error}
        </Banner>
      )}

      {usage?.metrics && (
        <div className="card" style={{ padding: 'var(--space-3)' }}>
          <div className="text-caption font-semibold" style={{ marginBottom: 'var(--space-2)' }}>
            Daily Usage ({usage.date})
          </div>
          <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
            {Object.entries(usage.metrics).map(([metric, info]) => (
              <div key={metric} className="text-caption font-mono">
                {metric}: <strong>{info.used}</strong> / {info.cap}
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 'var(--space-3)' }}>
        {modules.map((mod) => (
          <div key={mod.module_key} className="card" style={{ padding: 'var(--space-4)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-2)' }}>
              <span className="font-semibold text-body">{mod.label}</span>
              <span className={`badge ${mod.enabled ? 'badge-success' : 'badge-outline'}`}>
                {mod.enabled ? 'ON' : 'OFF'}
              </span>
            </div>

            {mod.module_key === 'publishing' && (
              <p className="text-caption text-secondary" style={{ marginBottom: 'var(--space-2)' }}>
                When enabled, approved drafts can be published to your connected Facebook Page.
              </p>
            )}

            {mod.config?.daily_cap !== undefined && (
              <div className="text-caption text-secondary" style={{ marginBottom: 'var(--space-2)' }}>
                Daily cap: <span className="font-mono">{mod.config.daily_cap}</span>
                {mod.config.language ? ` · Language: ${mod.config.language}` : ''}
                {mod.config.tone ? ` · Tone: ${mod.config.tone}` : ''}
              </div>
            )}

            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: 'var(--space-2)' }}>
              <Button
                variant={mod.enabled ? 'secondary' : 'primary'}
                size="sm"
                loading={savingKey === mod.module_key}
                disabled={savingKey === mod.module_key}
                onClick={() => handleToggle(mod)}
              >
                {mod.enabled ? 'Turn OFF' : 'Turn ON'}
              </Button>

              {mod.module_key === 'marketing_drafts' && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={savingKey === mod.module_key}
                  onClick={() =>
                    updateModule(mod.module_key, mod.enabled, {
                      language: mod.config?.language === 'bn' ? 'en' : 'bn',
                    })
                  }
                >
                  Lang: {mod.config?.language === 'en' ? 'EN' : 'BN'}
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>

      <ConfirmDialog
        isOpen={publishConfirmOpen}
        onClose={() => setPublishConfirmOpen(false)}
        onConfirm={() => {
          setPublishConfirmOpen(false)
          updateModule('publishing', true, undefined)
        }}
        title="Enable Facebook Page Publishing?"
        message="Enabling publishing allows approved marketing drafts to be posted directly to your connected Facebook Page. Drafts still require explicit approval."
        confirmLabel="Enable Publishing"
        variant="primary"
        isLoading={savingKey === 'publishing'}
      />

      {role === 'OWNER' && credentials.length > 0 && (
        <div className="card stack-sm" style={{ padding: 'var(--space-4)', marginTop: 'var(--space-4)' }}>
          <h4 className="text-body font-semibold" style={{ margin: 0 }}>
            Integrations &amp; Keys (Optional BYO Key)
          </h4>
          <p className="text-caption text-secondary" style={{ margin: 0 }}>
            Platform defaults are used automatically. Optionally override with your own encrypted workspace key.
          </p>
          {keyStatusMsg && (
            <Banner variant="info" title="Credential status">
              {keyStatusMsg}
            </Banner>
          )}
          <div className="stack-sm">
            {credentials.map((cred) => (
              <div
                key={cred.provider}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px',
                  padding: '8px 0',
                  borderBottom: '1px solid var(--color-border)',
                }}
              >
                <div>
                  <span className="font-semibold text-caption">{cred.label}</span>{' '}
                  <span className={`badge ${cred.configured ? 'badge-success' : cred.using_platform_default ? 'badge-outline' : 'badge-warning'}`}>
                    {cred.configured
                      ? `Custom (••••${cred.last4})`
                      : cred.using_platform_default
                        ? 'Platform Default'
                        : 'Not Configured'}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <Input
                    type="password"
                    placeholder={`Enter ${cred.provider} key...`}
                    value={keyDrafts[cred.provider] || ''}
                    onChange={(e) => setKeyDrafts({ ...keyDrafts, [cred.provider]: e.target.value })}
                    aria-label={`${cred.label} key`}
                  />
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={!keyDrafts[cred.provider]}
                    onClick={async () => {
                      await clientApi(`businesses/${businessId}/settings/credentials`, {
                        method: 'PUT',
                        body: { provider: cred.provider, value: keyDrafts[cred.provider] },
                      })
                      setKeyDrafts({ ...keyDrafts, [cred.provider]: '' })
                      setKeyStatusMsg(`Saved ${cred.label} key.`)
                      loadData()
                    }}
                  >
                    {cred.configured ? 'Replace' : 'Save'}
                  </Button>
                  {cred.configured && (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={async () => {
                        await clientApi(`businesses/${businessId}/settings/credentials?provider=${cred.provider}`, {
                          method: 'DELETE',
                        })
                        setKeyStatusMsg(`Removed ${cred.label} key.`)
                        loadData()
                      }}
                    >
                      Remove
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      const res = await clientApi(`businesses/${businessId}/settings/credentials/test`, {
                        method: 'POST',
                        body: { provider: cred.provider },
                      })
                      setKeyStatusMsg(res.ok ? `${cred.label}: Connected (••••${res.last4})` : res.message)
                    }}
                  >
                    Test
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
