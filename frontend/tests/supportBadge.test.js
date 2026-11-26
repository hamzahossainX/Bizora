import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { computeSupportBadgeCount } from '../src/lib/supportBadge.js'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('computeSupportBadgeCount accurately calculates unread messages or open cases', () => {
  // Empty or invalid inputs
  assert.equal(computeSupportBadgeCount([]), 0)
  assert.equal(computeSupportBadgeCount(null), 0)
  assert.equal(computeSupportBadgeCount(undefined), 0)

  // Unread counts sum
  const convsWithUnread = [
    { id: 1, unread_count: 2, status: 'OPEN' },
    { id: 2, unread_count: 3, status: 'OPEN' },
    { id: 3, unread_count: 0, status: 'RESOLVED' },
  ]
  assert.equal(computeSupportBadgeCount(convsWithUnread), 5)

  // When all unread counts are 0, fall back to open conversations count
  const convsZeroUnread = [
    { id: 1, unread_count: 0, status: 'OPEN' },
    { id: 2, unread_count: 0, status: 'RESOLVED' },
    { id: 3, unread_count: 0, status: 'OPEN' },
  ]
  assert.equal(computeSupportBadgeCount(convsZeroUnread), 2)

  // When all are resolved and 0 unread
  const convsResolved = [
    { id: 1, unread_count: 0, status: 'RESOLVED' },
    { id: 2, unread_count: 0, status: 'RESOLVED' },
  ]
  assert.equal(computeSupportBadgeCount(convsResolved), 0)
})

test('AppShell source does not hard-code Support badge to 3, polls unread-count, and updates tab title', () => {
  const appShellSource = read('../src/components/AppShell.js')

  // Verify badge: '3' is NOT in NAVIGATION_GROUPS for support
  assert.doesNotMatch(appShellSource, /key:\s*'support'[\s\S]*?badge:\s*'3'/)

  // Verify lightweight unread-count endpoint, 7s polling, visibility pause, backoff, and tab title
  assert.match(appShellSource, /supportBadgeCount/)
  assert.match(appShellSource, /support\/unread-count/)
  assert.match(appShellSource, /7000/)
  assert.match(appShellSource, /visibilitychange/)
  assert.match(appShellSource, /window\.addEventListener\('focus',/)
  assert.match(appShellSource, /document\.title = supportBadgeCount > 0/)
})

test('Support component marks threads read, polls at 7s, and shows New messages chip when scrolled up', () => {
  const supportSource = read('../src/components/Support.js')
  assert.match(supportSource, /\/mark-read/)
  assert.match(supportSource, /bizora:support-unread-updated/)
  assert.match(supportSource, /visibilitychange/)
  assert.match(supportSource, /7000/)
  assert.match(supportSource, /New messages/)
})
