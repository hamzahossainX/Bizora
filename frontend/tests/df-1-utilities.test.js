import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

test('DF-1: utilities.css defines missing utility classes and uses tokens only', () => {
  const cssPath = path.resolve('src/styles/utilities.css')
  assert.ok(fs.existsSync(cssPath), 'src/styles/utilities.css must exist')

  const css = fs.readFileSync(cssPath, 'utf8')

  const requiredClasses = [
    'text-muted',
    'text-secondary',
    'text-primary',
    'text-success',
    'text-caption',
    'text-body',
    'text-card',
    'font-semibold',
    'items-center',
    'gap-1',
  ]

  for (const cls of requiredClasses) {
    const classRegex = new RegExp(`\\.${cls}\\b`)
    assert.ok(classRegex.test(css), `utilities.css must define rule for .${cls}`)
  }

  // No raw hex colors
  assert.strictEqual(/#[0-9a-fA-F]{3,8}\b/.test(css), false, 'utilities.css must not contain hex colors')

  // No raw px values
  assert.strictEqual(/\b[0-9]+px\b/.test(css), false, 'utilities.css must not contain px values')

  // Layout imports utilities.css
  const layoutPath = path.resolve('src/app/layout.js')
  assert.ok(fs.existsSync(layoutPath), 'src/app/layout.js must exist')
  const layout = fs.readFileSync(layoutPath, 'utf8')
  assert.ok(
    layout.includes('../styles/utilities.css'),
    'src/app/layout.js must import ../styles/utilities.css',
  )
})
