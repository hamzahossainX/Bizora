'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { Banner, Button, StatusChip, ConfirmDialog } from '@/components/ui'
import { clientApi } from '@/lib/clientApi'
import { providersPath } from '@/lib/configuration/paths'
import { normalizePage } from '@/lib/configuration/normalize'
import { normalizeProvider, CONNECTIONS_RESOURCE } from '@/lib/configuration/integrations'
import ConfigResourceManager from './ConfigResourceManager'

export default function ConfigConnections({ businessId, role, timezone }) {
  const [providers, setProviders] = useState([])
  const [loadError, setLoadError] = useState(null)

  // Messenger Connection State
  const [messengerStatus, setMessengerStatus] = useState(null)
  const [messengerLoading, setMessengerLoading] = useState(false)
  const [messengerActionLoading, setMessengerActionLoading] = useState(false)
  const [messengerBanner, setMessengerBanner] = useState({ type: '', text: '' })
  const [disconnectConfirmOpen, setDisconnectConfirmOpen] = useState(false)

  const canManage = role === 'OWNER' || role === 'MANAGER'

  const loadMessengerStatus = async () => {
    setMessengerLoading(true)
    try {
      const res = await clientApi(`businesses/${businessId}/integrations/messenger/status/`)
      setMessengerStatus(res)
    } catch (err) {
      // Non-blocking: fail quietly if route is not enabled
    } finally {
      setMessengerLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    async function loadProviders() {
      setLoadError(null)
      try {
        const data = await clientApi(providersPath(businessId, { pageSize: 100 }))
        const norm = normalizePage(data, normalizeProvider)
        if (active) {
          setProviders(norm.results)
        }
      } catch (err) {
        if (active) {
          setLoadError(err?.detail || err?.message || 'Could not load providers')
          setProviders([])
        }
      }
    }
    loadProviders()
    loadMessengerStatus()
    return () => {
      active = false
    }
  }, [businessId])

  const handleDisconnectMessenger = () => {
    setDisconnectConfirmOpen(true)
  }

  const performDisconnectMessenger = async () => {
    setMessengerActionLoading(true)
    setMessengerBanner({ type: '', text: '' })
    try {
      await clientApi(`businesses/${businessId}/integrations/messenger/disconnect/`, {
        method: 'POST',
      })
      setMessengerBanner({ type: 'success', text: 'Facebook Page disconnected successfully.' })
      await loadMessengerStatus()
    } catch (err) {
      setMessengerBanner({ type: 'danger', text: err.detail || err.message || 'Disconnect failed.' })
    } finally {
      setMessengerActionLoading(false)
      setDisconnectConfirmOpen(false)
    }
  }

  const handleConnectPendingPage = async (page) => {
    setMessengerActionLoading(true)
    setMessengerBanner({ type: '', text: '' })
    try {
      await clientApi(`businesses/${businessId}/integrations/messenger/connect/`, {
        method: 'POST',
        body: { page_id: page.id, page_name: page.name },
      })
      setMessengerBanner({ type: 'success', text: `Connected Facebook Page: ${page.name}` })
      await loadMessengerStatus()
    } catch (err) {
      setMessengerBanner({ type: 'danger', text: err.detail || err.message || 'Failed to connect Page.' })
    } finally {
      setMessengerActionLoading(false)
    }
  }

  const handleConnectOAuth = async () => {
    setMessengerActionLoading(true)
    setMessengerBanner({ type: '', text: '' })
    try {
      const res = await clientApi(`businesses/${businessId}/integrations/messenger/oauth/start/`)
      if (res?.oauth_url) {
        window.location.href = res.oauth_url
      } else {
        setMessengerBanner({ type: 'danger', text: 'Unable to start OAuth flow. Check Meta App settings.' })
      }
    } catch (err) {
      setMessengerBanner({ type: 'danger', text: err.detail || err.message || 'OAuth start failed.' })
    } finally {
      setMessengerActionLoading(false)
    }
  }

  const context = { providers }

  return (
    <div className="stack" style={{ gap: 'var(--space-4, 16px)' }}>
      {loadError && (
        <Banner variant="danger" title="Could not load providers">
          {loadError}
        </Banner>
      )}

      {/* Facebook Messenger Dedicated Integration Card */}
      <div className="card" style={{ padding: 'var(--space-4, 16px)' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '8px',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}>Facebook Page Messenger</h3>
            <p className="text-caption text-secondary" style={{ margin: '4px 0 0 0' }}>
              Connect your official Facebook Page for inbound messaging and human agent replies in the Support
              Unified Inbox.
            </p>
          </div>
          {messengerStatus && (
            <StatusChip status={messengerStatus.connected ? 'CONNECTED' : 'DISCONNECTED'} size="sm" />
          )}
        </div>

        {messengerBanner.text && (
          <div style={{ margin: '8px 0' }}>
            <Banner variant={messengerBanner.type}>{messengerBanner.text}</Banner>
          </div>
        )}

        <div
          style={{
            marginTop: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <div>
            {messengerStatus?.connected ? (
              <div className="stack-xs">
                {(messengerStatus.pages && messengerStatus.pages.length > 0
                  ? messengerStatus.pages
                  : [
                      {
                        id: 'primary',
                        page_id: messengerStatus.page_id,
                        page_name: messengerStatus.page_name,
                        token_health: messengerStatus.token_health,
                        last_webhook_at: messengerStatus.last_webhook_at,
                      },
                    ]
                ).map((pg) => (
                  <div key={pg.page_id} className="stack-xs">
                    <span className="text-caption font-mono">
                      Active Page: <strong>{pg.page_name || pg.page_id}</strong> (ID: {pg.page_id})
                      {' · '}
                      <span
                        className={`badge ${
                          pg.health === 'NEEDS_RECONNECT'
                            ? 'badge-danger'
                            : pg.health === 'MISSING_PERMISSION'
                              ? 'badge-warning'
                              : 'badge-success'
                        }`}
                      >
                        {pg.health === 'NEEDS_RECONNECT'
                          ? 'Needs reconnect'
                          : pg.health === 'MISSING_PERMISSION'
                            ? 'Missing permission'
                            : 'Healthy'}
                      </span>
                    </span>
                    {pg.last_error && (
                      <span className="text-caption text-danger">{pg.last_error}</span>
                    )}
                    {Array.isArray(pg.missing_publish_scopes) && pg.missing_publish_scopes.length > 0 && (
                      <span className="text-caption text-warning">
                        Missing permissions: {pg.missing_publish_scopes.join(', ')}
                      </span>
                    )}
                    <span className="text-caption text-secondary">
                      Token: {pg.token_health || 'VALID'}
                      {pg.health === 'NEEDS_RECONNECT' && (
                        <>
                          {' · '}
                          <button
                            type="button"
                            className="text-primary underline"
                            onClick={handleConnectOAuth}
                            disabled={!canManage || messengerActionLoading}
                          >
                            Reconnect
                          </button>
                        </>
                      )}
                      {pg.last_webhook_at
                        ? ` · Last webhook: ${new Date(pg.last_webhook_at).toLocaleString()}`
                        : ' · No webhook received yet'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <span className="text-caption text-secondary">
                No active Facebook Page connected. Connect one or more Pages from this panel.
              </span>
            )}
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {messengerStatus?.connected ? (
              <>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleConnectOAuth}
                  loading={messengerActionLoading}
                  disabled={!canManage || messengerActionLoading}
                >
                  Connect another Page
                </Button>
                {Array.isArray(messengerStatus.missing_publish_scopes) &&
                  messengerStatus.missing_publish_scopes.length > 0 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={handleConnectOAuth}
                      loading={messengerActionLoading}
                      disabled={!canManage || messengerActionLoading}
                    >
                      Reconnect to grant publishing permission
                    </Button>
                  )}
                <Button
                  variant="danger"
                  size="sm"
                  onClick={handleDisconnectMessenger}
                  loading={messengerActionLoading}
                  disabled={!canManage || messengerActionLoading}
                  title={!canManage ? 'Requires Manager role' : 'Disconnect Page'}
                >
                  Disconnect Page
                </Button>
              </>
            ) : (
              <>
                {Array.isArray(messengerStatus?.pending_pages) && messengerStatus.pending_pages.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {messengerStatus.pending_pages.map((p) => (
                      <Button
                        key={p.id}
                        variant="primary"
                        size="sm"
                        onClick={() => handleConnectPendingPage(p)}
                        loading={messengerActionLoading}
                        disabled={!canManage || messengerActionLoading}
                      >
                        Connect {p.name}
                      </Button>
                    ))}
                  </div>
                )}
                <Button
                  variant={messengerStatus?.pending_pages?.length ? 'secondary' : 'primary'}
                  size="sm"
                  onClick={handleConnectOAuth}
                  loading={messengerActionLoading}
                  disabled={!canManage || messengerActionLoading}
                  title={!canManage ? 'Requires Manager role' : 'Connect Facebook Page'}
                >
                  Connect Facebook Page
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      <p className="text-caption text-secondary">
        <Link href={`/business/${businessId}/admin/integrations`} className="text-primary hover:underline">
          Open Integrations & Sync for health, syncs and connection tests
        </Link>
      </p>

      <ConfigResourceManager
        resource={CONNECTIONS_RESOURCE}
        context={context}
        businessId={businessId}
        role={role}
        timezone={timezone}
      />

      <ConfirmDialog
        isOpen={disconnectConfirmOpen}
        onClose={() => setDisconnectConfirmOpen(false)}
        onConfirm={performDisconnectMessenger}
        title="Disconnect Facebook Messenger"
        message="Are you sure you want to disconnect Facebook Messenger? Historical threads will be preserved, but you will not receive new messages."
        confirmLabel="Disconnect"
        variant="danger"
        isLoading={messengerActionLoading}
      />
    </div>
  )
}
