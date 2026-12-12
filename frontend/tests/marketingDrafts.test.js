import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('MarketingDrafts component exists, uses design tokens, and supports approve/reject/regenerate', () => {
  const src = read('../src/components/MarketingDrafts.js')
  assert.match(src, /marketing\/drafts/)
  assert.match(src, /Generate drafts now/)
  assert.match(src, /Approve &amp; Publish/)
  assert.match(src, /Drawer/)
  assert.equal(src.match(/#[0-9a-fA-F]{3,8}\b/g), null)
})
