import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { answerModeLabel, answerSources } from '../src/lib/ai/source.js'

test('answerSources labels tools and describes arguments', () => {
  const rows = answerSources([
    { id: 'S1', tool: 'sales_summary', arguments: { days: 30 }, ok: true },
    { id: 'S2', tool: 'order_lookup', arguments: { order_number: 'NOK-1' }, ok: false, error: 'Not found' },
    { id: 'S3', tool: 'new_tool', arguments: {}, ok: true },
    null,
    { tool: 'missing_id' },
  ])
  assert.deepEqual(rows, [
    { id: 'S1', label: 'Sales summary', detail: 'days: 30', ok: true },
    { id: 'S2', label: 'Order lookup', detail: 'Not found', ok: false },
    { id: 'S3', label: 'new_tool', detail: '', ok: true },
  ])
  assert.deepEqual(answerSources(undefined), [])
})

test('answerModeLabel is honest about fallback', () => {
  assert.match(answerModeLabel('tool_calling'), /live data/)
  assert.match(answerModeLabel('fallback'), /No AI answer/)
  assert.equal(answerModeLabel('other'), null)
})

test('AI Studio renders the answer sources', () => {
  const src = readFileSync(new URL('../src/components/AiStudio.js', import.meta.url), 'utf8')
  assert.match(src, /answerSources\(queryResult\.sources\)/)
  assert.match(src, /answerModeLabel\(queryResult\.mode\)/)
})
