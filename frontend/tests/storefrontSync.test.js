import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

test('StorefrontSync enforces design tokens, no trailing slash, and all UI states', () => {
  const componentPath = path.resolve('src/components/StorefrontSync.js')
  const content = fs.readFileSync(componentPath, 'utf8')

  // Zero raw hex or rgb colors
  const hexMatches = content.match(/#(?:[0-9a-fA-F]{3}){1,2}\b/g) || []
  assert.equal(hexMatches.length, 0, `Found raw hex colors in StorefrontSync.js: ${hexMatches.join(', ')}`)

  // Client API path must not use a trailing slash (proxy route appends it)
  assert.ok(
    content.includes('businesses/${businessId}/integrations/storefront/status'),
    'StorefrontSync must call businesses/${businessId}/integrations/storefront/status',
  )
  assert.ok(
    !content.includes('integrations/storefront/status/'),
    'StorefrontSync must not pass a trailing slash to clientApi',
  )

  // Required honest UI states
  assert.ok(
    content.includes('<UnavailableState'),
    'StorefrontSync must handle disconnected/error states calmly',
  )
  assert.ok(content.includes('<StatusChip'), 'StorefrontSync must use StatusChip (icon + label)')
  assert.ok(content.includes('<EmptyState'), 'StorefrontSync must handle empty recent_logs cleanly')
  assert.ok(content.includes('dateTime('), 'StorefrontSync must format timestamps via dateTime formatter')
})

test('Admin Integrations workspace mounts Storefront Sync tab', () => {
  const adminPath = path.resolve('src/components/Admin.js')
  const content = fs.readFileSync(adminPath, 'utf8')

  assert.ok(content.includes("import StorefrontSync from './StorefrontSync'"))
  assert.ok(content.includes("setIntegrationsSubTab('storefront')"))
  assert.ok(content.includes('Storefront Sync'))
  assert.ok(content.includes('<StorefrontSync businessId={businessId} />'))
})
