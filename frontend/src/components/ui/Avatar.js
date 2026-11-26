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
  MESSENGER: '#1877F2',
  WHATSAPP: '#25D366',
  EMAIL: '#4B5563',
  WEB_CHAT: '#0284C7',
  SMS: '#D97706',
}

const BG_PALETTE = [
  '#1D4ED8', // blue-700
  '#047857', // emerald-700
  '#B45309', // amber-700
  '#6D28D9', // purple-700
  '#BE185D', // pink-700
  '#0E7490', // cyan-700
  '#4338CA', // indigo-700
  '#C2410C', // orange-700
  '#0F766E', // teal-700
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
  sm: { size: 30, fontSize: '11px', badgeSize: 12, badgeIconSize: 7 },
  md: { size: 40, fontSize: '14px', badgeSize: 16, badgeIconSize: 9 },
  lg: { size: 52, fontSize: '18px', badgeSize: 18, badgeIconSize: 11 },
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
  const bgColor = getDeterministicColor(name)
  const ChannelIcon = channel ? CHANNEL_ICONS[channel.toUpperCase()] : null
  const channelBg = channel ? CHANNEL_COLORS[channel.toUpperCase()] : null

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
        backgroundColor: src && !imgError ? 'var(--color-surface-subtle)' : bgColor,
        color: '#FFFFFF',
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

      {showChannelBadge && ChannelIcon && channelBg && (
        <span
          className="avatar-channel-badge"
          style={{
            position: 'absolute',
            bottom: -2,
            right: -2,
            width: conf.badgeSize,
            height: conf.badgeSize,
            borderRadius: '50%',
            backgroundColor: channelBg,
            border: '2px solid var(--color-surface, #FFFFFF)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#FFFFFF',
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
