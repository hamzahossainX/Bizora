import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, act, renderHook } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast, useToastStore } from '@/stores/admin/toast-store';
import { useAdminUiStore } from '@/stores/admin/ui-store';
import { useAnnounceStore } from '@/stores/announce-store';
import {
  Banner,
  ConfirmHost,
  Switch,
  Tabs,
  Textarea,
  useConfirm,
} from '@/components/admin/ui';

describe('AD-04: Admin UI Primitives', () => {
  beforeEach(() => {
    vi.useRealTimers();
    useToastStore.setState({ toasts: [] });
    useAnnounceStore.setState({ message: '', nonce: 0 });
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('toast: push 1 toast, 4 pushes keep 3, auto-dismiss success in 5s but not error, announcer notified', () => {
    vi.useFakeTimers();

    toast.success('Saved');
    expect(useToastStore.getState().toasts).toHaveLength(1);
    expect(useToastStore.getState().toasts[0].message).toBe('Saved');
    expect(useAnnounceStore.getState().message).toBe('Saved');

    // 4 pushes keep max 3 (oldest dropped)
    toast.info('Second');
    toast.error('Third Error');
    toast.success('Fourth');

    const toasts = useToastStore.getState().toasts;
    expect(toasts).toHaveLength(3);
    expect(toasts.map((t) => t.message)).toEqual(['Second', 'Third Error', 'Fourth']);

    // Advance 5 seconds: Second and Fourth (success/info) should auto-dismiss, Third Error remains
    act(() => {
      vi.advanceTimersByTime(5000);
    });

    const remaining = useToastStore.getState().toasts;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].message).toBe('Third Error');
    expect(remaining[0].kind).toBe('error');
  });

  it('Switch: renders with accessible label and click triggers onCheckedChange', async () => {
    const spy = vi.fn();
    render(<Switch label="Active in the shop" checked={false} onCheckedChange={spy} />);

    const switchEl = screen.getByRole('switch', { name: 'Active in the shop' });
    expect(switchEl).toBeDefined();

    fireEvent.click(switchEl);
    expect(spy).toHaveBeenCalledWith(true);
  });

  it('Tabs: renders tabs with active tab aria-selected=true', () => {
    render(
      <Tabs
        defaultValue="overview"
        tabs={[
          { value: 'overview', label: 'Overview' },
          { value: 'products', label: 'Products', count: 42 },
          { value: 'settings', label: 'Settings' },
        ]}
      />,
    );

    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(3);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[1]).toHaveAttribute('aria-selected', 'false');
    expect(tabs[2]).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByText('42')).toBeDefined();
  });

  it('useConfirm + ConfirmHost: opens dialog, confirm resolves true, cancel resolves false', async () => {
    function TestComponent() {
      const { confirm } = useConfirm();
      return (
        <div>
          <ConfirmHost />
          <button
            onClick={async () => {
              const res = await confirm({
                title: 'Delete image?',
                body: 'This action cannot be undone.',
                confirmLabel: 'Delete',
                tone: 'danger',
              });
              const statusEl = document.getElementById('result');
              if (statusEl) statusEl.textContent = res ? 'confirmed' : 'cancelled';
            }}
          >
            Trigger
          </button>
          <span id="result" />
        </div>
      );
    }

    render(<TestComponent />);

    // Click trigger to open confirm dialog
    fireEvent.click(screen.getByText('Trigger'));

    expect(screen.getByText('Delete image?')).toBeDefined();
    expect(screen.getByText('This action cannot be undone.')).toBeDefined();

    // Click confirm button ("Delete")
    const deleteBtn = screen.getByRole('button', { name: 'Delete' });
    await act(async () => {
      fireEvent.click(deleteBtn);
    });

    expect(screen.getByText('confirmed')).toBeDefined();

    // Now test cancel
    await act(async () => {
      fireEvent.click(screen.getByText('Trigger'));
    });
    const cancelBtn = screen.getByRole('button', { name: 'Cancel' });
    await act(async () => {
      fireEvent.click(cancelBtn);
    });

    expect(screen.getByText('cancelled')).toBeDefined();
  });

  it('Banner: renders role=status for warning/info/success and role=alert for danger', () => {
    const { rerender } = render(<Banner tone="warning">Warning notice</Banner>);
    expect(screen.getByRole('status')).toBeDefined();
    expect(screen.getByText('Warning notice')).toBeDefined();

    rerender(<Banner tone="info">Info notice</Banner>);
    expect(screen.getByRole('status')).toBeDefined();

    rerender(<Banner tone="success">Success notice</Banner>);
    expect(screen.getByRole('status')).toBeDefined();

    rerender(<Banner tone="danger">Critical error</Banner>);
    expect(screen.getByRole('alert')).toBeDefined();
  });

  it('Textarea: grows rows attribute when 10 lines are entered', () => {
    render(<Textarea aria-label="Note" defaultValue="Line 1" />);
    const textarea = screen.getByRole('textbox', { name: 'Note' }) as HTMLTextAreaElement;
    expect(textarea.rows).toBe(3);

    const tenLines = Array.from({ length: 10 }, (_, i) => `Line ${i + 1}`).join('\n');
    fireEvent.change(textarea, { target: { value: tenLines } });
    expect(textarea.rows).toBe(10);
  });

  it('ui-store: density toggle persists to localStorage key aurelo-admin-density', () => {
    const { result } = renderHook(() => useAdminUiStore());
    expect(result.current.density).toBe('comfortable');

    act(() => {
      result.current.setDensity('compact');
    });

    expect(result.current.density).toBe('compact');
    expect(localStorage.getItem('aurelo-admin-density')).toBe('compact');

    act(() => {
      result.current.setDensity('comfortable');
    });
    expect(localStorage.getItem('aurelo-admin-density')).toBe('comfortable');
  });
});
