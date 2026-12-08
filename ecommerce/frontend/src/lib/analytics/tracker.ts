/**
 * First-party behaviour tracker. Sends browsing events to the Bizora storefront channel
 * (`POST /api/store/events`, proxied to `/storefront/<business>/v1/events`).
 *
 * Only browsing signals are sent from the browser. Cart changes, sign-in and purchases are
 * recorded by the server, and the browser never sends email, phone or other personal data.
 * Disabled unless NEXT_PUBLIC_TRACKING_ENABLED=true, and always off when Do Not Track is set or
 * the shopper opted out (localStorage `aur_tracking_optout` = "1").
 */

export type TrackEventType =
  'page_view' | 'product_view' | 'category_view' | 'search' | 'begin_checkout';

export interface TrackEvent {
  type: TrackEventType;
  url?: string;
  title?: string;
  productSlug?: string;
  variantId?: string;
  categorySlug?: string;
  query?: string;
  occurredAt?: string;
}

export interface TrackerOptions {
  endpoint?: string;
  flushDelayMs?: number;
  maxBatch?: number;
  enabled?: () => boolean;
  send?: (endpoint: string, body: string, onUnload: boolean) => void;
}

export const OPT_OUT_KEY = 'aur_tracking_optout';

export function trackingAllowed(): boolean {
  if (typeof window === 'undefined') return false;
  if (process.env.NEXT_PUBLIC_TRACKING_ENABLED !== 'true') return false;
  const dnt =
    (typeof navigator !== 'undefined' && navigator.doNotTrack) ||
    (window as unknown as { doNotTrack?: string }).doNotTrack;
  if (dnt === '1' || dnt === 'yes') return false;
  try {
    if (window.localStorage.getItem(OPT_OUT_KEY) === '1') return false;
  } catch {
    // Storage may be blocked; tracking stays allowed by the env flag alone.
  }
  return true;
}

function defaultSend(endpoint: string, body: string, onUnload: boolean): void {
  if (onUnload && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    const queued = navigator.sendBeacon(endpoint, new Blob([body], { type: 'application/json' }));
    if (queued) return;
  }
  void fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    credentials: 'same-origin',
    keepalive: true,
  }).catch(() => {
    // Tracking is best effort and must never surface errors to shoppers.
  });
}

export function createTracker(options: TrackerOptions = {}) {
  const endpoint = options.endpoint ?? '/api/store/events';
  const flushDelayMs = options.flushDelayMs ?? 2000;
  const maxBatch = options.maxBatch ?? 20;
  const enabled = options.enabled ?? trackingAllowed;
  const send = options.send ?? defaultSend;

  let queue: TrackEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  function flush(onUnload = false): void {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    while (queue.length > 0) {
      const batch = queue.slice(0, maxBatch);
      queue = queue.slice(maxBatch);
      const context =
        typeof document !== 'undefined' && document.referrer ? { referrer: document.referrer } : {};
      send(endpoint, JSON.stringify({ events: batch, context }), onUnload);
    }
  }

  function track(event: TrackEvent): void {
    if (!enabled()) return;
    const location = typeof window !== 'undefined' ? window.location.href : undefined;
    queue.push({
      url: location,
      title: typeof document !== 'undefined' ? document.title : undefined,
      occurredAt: new Date().toISOString(),
      ...event,
    });
    if (queue.length >= maxBatch) {
      flush();
    } else if (!timer) {
      timer = setTimeout(() => flush(), flushDelayMs);
    }
  }

  function pending(): number {
    return queue.length;
  }

  return { track, flush, pending };
}

export const tracker = createTracker();

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => tracker.flush(true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') tracker.flush(true);
  });
}

export function track(event: TrackEvent): void {
  tracker.track(event);
}
