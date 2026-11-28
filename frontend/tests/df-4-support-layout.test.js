import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

test('DF-4: inbox-thread-header and inbox-channel-tabs wrap properly in components.css', () => {
  const cssPath = path.resolve('src/styles/components.css')
  assert.ok(fs.existsSync(cssPath), 'src/styles/components.css must exist')

  const css = fs.readFileSync(cssPath, 'utf8')

  // .inbox-thread-header contains flex-wrap: wrap
  const threadHeaderMatch = css.match(/\.inbox-thread-header\s*\{([^}]+)\}/)
  assert.ok(threadHeaderMatch, '.inbox-thread-header rule must exist in components.css')
  assert.ok(
    threadHeaderMatch[1].includes('flex-wrap: wrap'),
    '.inbox-thread-header rule must include flex-wrap: wrap',
  )

  // .inbox-channel-tabs contains flex-wrap: wrap or overflow-x: auto
  const channelTabsMatch = css.match(/\.inbox-channel-tabs\s*\{([^}]+)\}/)
  assert.ok(channelTabsMatch, '.inbox-channel-tabs rule must exist in components.css')
  assert.ok(
    channelTabsMatch[1].includes('flex-wrap: wrap') || channelTabsMatch[1].includes('overflow-x: auto'),
    '.inbox-channel-tabs rule must include flex-wrap: wrap or overflow-x: auto',
  )
})
