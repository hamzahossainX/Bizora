import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('SetupChecklist renders 5 self-serve onboarding steps with zero raw hex', () => {
  const src = read('../src/components/SetupChecklist.js')
  assert.match(src, /1\. Add products/)
  assert.match(src, /2\. Connect a Facebook Page/)
  assert.match(src, /3\. Grant publishing permission/)
  assert.match(src, /4\. Turn on Marketing/)
  assert.match(src, /5\. Generate first draft/)
  assert.equal(src.match(/#[0-9a-fA-F]{3,8}\b/g), null)
})
