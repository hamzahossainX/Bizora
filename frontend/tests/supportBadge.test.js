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

test('AppShell source does not hard-code Support badge to 3 and listens for focus refresh', () => {
  const appShellSource = read('../src/components/AppShell.js')

  // Verify badge: '3' is NOT in NAVIGATION_GROUPS for support
  assert.doesNotMatch(appShellSource, /key:\s*'support'[\s\S]*?badge:\s*'3'/)

  // Verify dynamic badge state and focus listener
  assert.match(appShellSource, /supportBadgeCount/)
  assert.match(appShellSource, /window\.addEventListener\('focus',/)
  assert.match(appShellSource, /computeSupportBadgeCount/)
})
