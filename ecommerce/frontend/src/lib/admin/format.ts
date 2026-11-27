import { formatDate } from '@/lib/format/date';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return formatUnit(kb, 'KB');
  }
  const mb = kb / 1024;
  return formatUnit(mb, 'MB');
}

function formatUnit(val: number, unit: string): string {
  if (val >= 10) {
    return `${Math.round(val)} ${unit}`;
  }
  const fixed = (Math.round(val * 10) / 10).toFixed(1);
  const clean = fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed;
  return `${clean} ${unit}`;
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Dhaka',
  }).format(new Date(iso));
}

export function formatRelative(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const diffMs = now.getTime() - d.getTime();
  const diffSec = Math.floor(diffMs / 1000);

  if (diffSec < 60) {
    return 'just now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin} min ago`;
  }
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) {
    return `${diffHour} h ago`;
  }
  const diffDays = Math.floor(diffHour / 24);
  if (diffDays < 7) {
    return `${diffDays} ${diffDays === 1 ? 'day' : 'days'} ago`;
  }
  return formatDate(iso);
}
