import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

test('DF-2: tokens.css has --text-overline: 12px and no styles contain font-size: 11px', () => {
  const tokensPath = path.resolve('src/styles/tokens.css')
  assert.ok(fs.existsSync(tokensPath), 'src/styles/tokens.css must exist')

  const tokensCss = fs.readFileSync(tokensPath, 'utf8')
  assert.ok(/--text-overline:\s*12px;/.test(tokensCss), 'tokens.css must define --text-overline: 12px;')

  const stylesDir = path.resolve('src/styles')
  const cssFiles = fs.readdirSync(stylesDir).filter((f) => f.endsWith('.css'))

  for (const file of cssFiles) {
    const fullPath = path.join(stylesDir, file)
    const content = fs.readFileSync(fullPath, 'utf8')
    assert.strictEqual(content.includes('font-size: 11px'), false, `${file} must not contain font-size: 11px`)
  }
})
