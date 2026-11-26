'use client'

import React, { useState } from 'react'
import { MessageSquare, Mail, Phone, Globe, Radio } from 'lucide-react'

const CHANNEL_ICONS = {
  MESSENGER: MessageSquare,
  WHATSAPP: MessageSquare,
  EMAIL: Mail,
  WEB_CHAT: Globe,
  SMS: Radio,
}

const CHANNEL_COLORS = {
  MESSENGER: { bg: 'var(--color-primary-subtle)', color: 'var(--color-primary-text)' },
  WHATSAPP: { bg: 'var(--color-success-subtle)', color: 'var(--color-success-text)' },
  EMAIL: { bg: 'var(--color-surface-subtle)', color: 'var(--color-text-secondary)' },
  WEB_CHAT: { bg: 'var(--color-info-subtle)', color: 'var(--color-info-text)' },
  SMS: { bg: 'var(--color-warning-subtle)', color: 'var(--color-warning-text)' },
}

const BG_PALETTE = [
  { bg: 'var(--color-primary-subtle)', color: 'var(--color-primary-text)' },
  { bg: 'var(--color-success-subtle)', color: 'var(--color-success-text)' },
  { bg: 'var(--color-warning-subtle)', color: 'var(--color-warning-text)' },
  { bg: 'var(--color-danger-subtle)', color: 'var(--color-danger-text)' },
  { bg: 'var(--color-info-subtle)', color: 'var(--color-info-text)' },
  { bg: 'var(--color-surface-subtle)', color: 'var(--color-text)' },
]

function getDeterministicColor(str) {
  if (!str) return BG_PALETTE[0]
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i)
    hash |= 0
  }
  const idx = Math.abs(hash) % BG_PALETTE.length
  return BG_PALETTE[idx]
}

function getInitials(name) {
  if (!name || typeof name !== 'string') return '?'
  const clean = name.trim().replace(/^Customer\s*#?/i, '')
  if (!clean) return 'C'
  const parts = clean.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase()
  }
  if (parts.length === 1) {
    const word = parts[0]
    return word.slice(0, 2).toUpperCase()
  }
  return '?'
}

const SIZES = {
  sm: { size: 30, fontSize: 'var(--text-caption, 12px)', badgeSize: 12, badgeIconSize: 8 },
  md: { size: 40, fontSize: 'var(--text-body, 14px)', badgeSize: 16, badgeIconSize: 9 },
  lg: { size: 52, fontSize: 'var(--text-section, 18px)', badgeSize: 18, badgeIconSize: 11 },
}

export function Avatar({
  name = '',
  src = null,
  channel = null,
  size = 'md',
  showChannelBadge = false,
  className = '',
  style = {},
  ...props
}) {
  const [imgError, setImgError] = useState(false)
  const conf = SIZES[size] || SIZES.md
  const initials = getInitials(name)
  const colorSpec = getDeterministicColor(name)
  const palette =
    typeof colorSpec === 'object' && colorSpec !== null
      ? colorSpec
      : { bg: colorSpec || 'var(--color-surface-subtle)', color: 'var(--color-text)' }
  const ChannelIcon = channel ? CHANNEL_ICONS[channel.toUpperCase()] : null
  const rawChannelBg = channel ? CHANNEL_COLORS[channel.toUpperCase()] : null
  const channelBadgeSpec =
    typeof rawChannelBg === 'object' && rawChannelBg !== null
      ? rawChannelBg
      : { bg: rawChannelBg || 'var(--color-surface-subtle)', color: 'var(--color-text)' }

  return (
    <div
      className={`avatar-wrapper ${className}`.trim()}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: conf.size,
        height: conf.size,
        minWidth: conf.size,
        minHeight: conf.size,
        borderRadius: '50%',
        backgroundColor: src && !imgError ? 'var(--color-surface-subtle)' : palette.bg,
        color: src && !imgError ? 'var(--color-text)' : palette.color,
        border: '1px solid var(--color-border-subtle)',
        fontWeight: 600,
        fontSize: conf.fontSize,
        lineHeight: 1,
        userSelect: 'none',
        flexShrink: 0,
        ...style,
      }}
      aria-label={name || 'Avatar'}
      role="img"
      {...props}
    >
      {src && !imgError ? (
        <img
          src={src}
          alt={name || 'Avatar'}
          onError={() => setImgError(true)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            borderRadius: '50%',
          }}
        />
      ) : (
        <span>{initials}</span>
      )}

      {showChannelBadge && ChannelIcon && rawChannelBg && (
        <span
          className="avatar-channel-badge"
          style={{
            position: 'absolute',
            bottom: -2,
            right: -2,
            width: conf.badgeSize,
            height: conf.badgeSize,
            borderRadius: '50%',
            backgroundColor: channelBadgeSpec.bg,
            border: '2px solid var(--color-surface)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: channelBadgeSpec.color,
          }}
          title={channel}
          aria-hidden="true"
        >
          <ChannelIcon size={conf.badgeIconSize} />
        </span>
      )}
    </div>
  )
}
