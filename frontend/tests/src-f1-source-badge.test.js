import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { aiSourceKind } from '../src/lib/ai/source.js'

test('AI answers are labelled by what actually produced them', () => {
  assert.equal(aiSourceKind('openai/gpt-oss-20b'), 'ai')
  assert.equal(aiSourceKind('fallback'), 'unavailable')
  assert.equal(aiSourceKind(undefined), 'unavailable')
})

test('real AI output and approvals are not labelled simulated', () => {
  const studio = fs.readFileSync(path.resolve('src/components/AiStudio.js'), 'utf8')
  assert.ok(!studio.includes('Approve (Simulated)'))
  assert.ok(!studio.includes('SimulatedBadge'))
  assert.ok(studio.includes('aiSourceKind(queryResult.model_name)'))
})
