import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTracker, OPT_OUT_KEY, trackingAllowed } from '@/lib/analytics/tracker';

describe('SF-40 behaviour tracker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    window.localStorage.clear();
  });

  it('batches events and flushes after the delay', () => {
    const send = vi.fn();
    const tracker = createTracker({ enabled: () => true, send, flushDelayMs: 1000 });
    tracker.track({ type: 'page_view' });
    tracker.track({ type: 'product_view', productSlug: 'ondo-stoneware-mug' });
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(send).toHaveBeenCalledTimes(1);
    const [endpoint, body] = send.mock.calls[0];
    expect(endpoint).toBe('/api/store/events');
    const parsed = JSON.parse(body as string);
    expect(parsed.events.map((e: { type: string }) => e.type)).toEqual([
      'page_view',
      'product_view',
    ]);
    expect(parsed.events[1].productSlug).toBe('ondo-stoneware-mug');
    expect(parsed.events[0].occurredAt).toBeTypeOf('string');
    expect(tracker.pending()).toBe(0);
  });

  it('flushes immediately when the batch is full and on unload', () => {
    const send = vi.fn();
    const tracker = createTracker({ enabled: () => true, send, maxBatch: 2 });
    tracker.track({ type: 'page_view' });
    tracker.track({ type: 'page_view' });
    expect(send).toHaveBeenCalledTimes(1);
    tracker.track({ type: 'search', query: 'mug' });
    tracker.flush(true);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][2]).toBe(true);
  });

  it('never sends personal data fields it was not given', () => {
    const send = vi.fn();
    const tracker = createTracker({ enabled: () => true, send });
    tracker.track({ type: 'begin_checkout' });
    tracker.flush();
    const event = JSON.parse(send.mock.calls[0][1] as string).events[0];
    expect(Object.keys(event).sort()).toEqual(['occurredAt', 'title', 'type', 'url']);
  });

  it('does nothing when disabled', () => {
    const send = vi.fn();
    const tracker = createTracker({ enabled: () => false, send });
    tracker.track({ type: 'page_view' });
    tracker.flush();
    expect(send).not.toHaveBeenCalled();
  });

  it('is gated by the env flag and the opt-out key', () => {
    vi.stubEnv('NEXT_PUBLIC_TRACKING_ENABLED', '');
    expect(trackingAllowed()).toBe(false);
    vi.stubEnv('NEXT_PUBLIC_TRACKING_ENABLED', 'true');
    expect(trackingAllowed()).toBe(true);
    window.localStorage.setItem(OPT_OUT_KEY, '1');
    expect(trackingAllowed()).toBe(false);
  });
});
