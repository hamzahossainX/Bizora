import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('BrainSettings component exists, uses design tokens, and gates publishing behind ConfirmDialog', () => {
  const src = read('../src/components/BrainSettings.js')
  assert.match(src, /settings\/features/)
  assert.match(src, /settings\/usage/)
  assert.match(src, /ConfirmDialog/)
  assert.match(src, /Enable Facebook Page Publishing\?/)
  // Zero raw hex colors
  assert.equal(src.match(/#[0-9a-fA-F]{3,8}\b/g), null)
})
