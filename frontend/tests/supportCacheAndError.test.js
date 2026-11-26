import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('authenticated business pages send Cache-Control private, no-store, must-revalidate', () => {
  const nextConfig = read('../next.config.mjs')
  assert.match(nextConfig, /source:\s*'\/business\/:path\*'/)
  assert.match(nextConfig, /key:\s*'Cache-Control'/)
  assert.match(nextConfig, /value:\s*'private, no-store, must-revalidate'/)
})

test('support page enforces force-dynamic, 5s timeout, and forwards conversationsError', () => {
  const supportPage = read('../src/app/business/[businessId]/support/[[...tab]]/page.js')
  assert.match(supportPage, /export const dynamic = 'force-dynamic'/)
  assert.match(supportPage, /timeoutMs:\s*5000/)
  assert.match(supportPage, /conversationsError=\{conversationsError\}/)
})

test('clientApi defaults to 5000ms AbortController timeout', () => {
  const clientApiSource = read('../src/lib/api/client.js')
  assert.match(clientApiSource, /timeoutMs = 5000/)
  assert.match(clientApiSource, /new AbortController\(\)/)
})

test('Support component renders error Banner with Retry button when conversationsLoadError is set', () => {
  const supportSource = read('../src/components/Support.js')
  assert.match(supportSource, /conversationsLoadError\s*\?/)
  assert.match(supportSource, /title="Could not load conversations"/)
  assert.match(supportSource, /onClick=\{refreshConversations\}/)
  assert.match(supportSource, />\s*Retry\s*<\/Button>/)
})
