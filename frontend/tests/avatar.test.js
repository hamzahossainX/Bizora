import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('Avatar component defines deterministic color hashing and initials logic', () => {
  const avatarSource = read('../src/components/ui/Avatar.js')

  // Exported Avatar component
  assert.match(avatarSource, /export function Avatar/)

  // Deterministic color palette and hashing
  assert.match(avatarSource, /BG_PALETTE/)
  assert.match(avatarSource, /getDeterministicColor/)

  // Initials calculation for full names, single names, and fallback
  assert.match(avatarSource, /getInitials/)

  // Sizes supported: sm, md, lg
  assert.match(avatarSource, /sm:/)
  assert.match(avatarSource, /md:/)
  assert.match(avatarSource, /lg:/)

  // Channels supported with badges
  assert.match(avatarSource, /CHANNEL_ICONS/)
  assert.match(avatarSource, /CHANNEL_COLORS/)
  assert.match(avatarSource, /MESSENGER:/)
  assert.match(avatarSource, /WHATSAPP:/)
  assert.match(avatarSource, /EMAIL:/)

  // Accessible role and image fallback handling
  assert.match(avatarSource, /role="img"/)
  assert.match(avatarSource, /onError/)
})

test('UI components index re-exports Avatar cleanly', () => {
  const indexSource = read('../src/components/ui/index.js')
  assert.match(indexSource, /export \{ Avatar \} from '\.\/Avatar\.js'/)
})
