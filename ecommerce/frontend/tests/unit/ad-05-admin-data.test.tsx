import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { statusPill } from '@/lib/admin/status';
import {
  readListQuery,
  writeListQuery,
  withFilter,
  type QuerySpec,
} from '@/lib/admin/query';
import {
  DataTable,
  Pager,
  Toolbar,
  Sparkline,
  JsonViewer,
  UnsavedChangesBar,
  type ColumnDef,
} from '@/components/admin/ui';

describe('AD-05: Admin Data-Display Components', () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('statusPill: maps order shipped and active false correctly', () => {
    expect(statusPill('order', 'shipped')).toEqual({
      variant: 'accent',
      label: 'Shipped',
    });
    expect(statusPill('active', false)).toEqual({
      variant: 'neutral',
      label: 'Archived',
    });
  });

  it('query helpers: readListQuery, writeListQuery, withFilter', () => {
    const testSpec: QuerySpec = [
      { key: 'q', type: 'string' },
      { key: 'status', type: 'enum', allowed: ['all', 'active', 'archived'], default: 'all' },
      { key: 'sort', type: 'enum', allowed: ['updated-desc', 'name-asc'], default: 'updated-desc' },
      { key: 'page', type: 'int', default: 1 },
      { key: 'pageSize', type: 'intEnum', allowed: [25, 50, 100], default: 25 },
    ];

    const params = new URLSearchParams('q=mug&page=1&sort=bad&status=archived');
    const parsed = readListQuery<{ q?: string; status?: string; sort?: string; page?: number }>(
      params,
      testSpec,
    );

    // q=mug is kept, page=1 is default (omitted), sort=bad is invalid (dropped), status=archived is kept
    expect(parsed).toEqual({
      q: 'mug',
      status: 'archived',
    });

    // writeListQuery round trip
    const serialized = writeListQuery(parsed, testSpec);
    expect(serialized).toBe('q=mug&status=archived');

    // withFilter drops page
    const queryWithPage = { q: 'mug', status: 'archived', page: 3 };
    const filtered = withFilter(queryWithPage, { status: 'active' });
    expect(filtered).toEqual({
      q: 'mug',
      status: 'active',
    });
    expect(filtered).not.toHaveProperty('page');
  });

  it('DataTable: 3 rows, caption, sortable header, selectable select-all, loading skeleton, empty state', () => {
    interface TestRow {
      id: string;
      name: string;
    }

    const rows: TestRow[] = [
      { id: '1', name: 'Item 1' },
      { id: '2', name: 'Item 2' },
      { id: '3', name: 'Item 3' },
    ];
    const columns: ColumnDef<TestRow>[] = [
      {
        key: 'name',
        header: 'Name',
        cell: (r) => r.name,
        sortKey: 'name-asc',
      },
    ];

    const sortSpy = vi.fn();
    const selectSpy = vi.fn();

    const { rerender } = render(
      <DataTable
        caption="Products list"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        sort="name-asc"
        onSortChange={sortSpy}
        selectable
        selected={[]}
        onSelectedChange={selectSpy}
        rowLabel={(r) => r.name}
      />,
    );

    // Caption and 3 rows rendered
    expect(screen.getByText('Products list')).toBeDefined();
    expect(screen.getByText('Item 1')).toBeDefined();
    expect(screen.getByText('Item 2')).toBeDefined();
    expect(screen.getByText('Item 3')).toBeDefined();

    // Clicking sortable header
    const sortBtn = screen.getByRole('button', { name: /Name/i });
    const sortHeader = sortBtn.closest('th');
    expect(sortHeader).toHaveAttribute('aria-sort', 'ascending');

    fireEvent.click(sortBtn);
    expect(sortSpy).toHaveBeenCalledWith('name-asc');

    // Clicking select all on this page
    const selectAllCheckbox = screen.getByRole('checkbox', { name: 'Select all on this page' });
    fireEvent.click(selectAllCheckbox);
    expect(selectSpy).toHaveBeenCalledWith(['1', '2', '3']);

    // Loading state renders 8 skeleton rows
    rerender(
      <DataTable
        caption="Products list"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        loading
      />,
    );
    const tableEl = screen.getByRole('table');
    const skeletonRows = tableEl.querySelectorAll('tbody tr[aria-hidden="true"]');
    expect(skeletonRows).toHaveLength(8);

    // Empty state renders empty node
    rerender(
      <DataTable
        caption="Products list"
        columns={columns}
        rows={[] as TestRow[]}
        rowKey={(r) => r.id}
        empty={<div>No products found.</div>}
      />,
    );
    expect(screen.getByText('No products found.')).toBeDefined();
  });

  it('Pager: page 2, pageSize 25, totalItems 213 shows range and next page calls onPageChange', () => {
    const pageChangeSpy = vi.fn();
    render(
      <Pager
        page={2}
        pageSize={25}
        totalItems={213}
        onPageChange={pageChangeSpy}
      />,
    );

    expect(screen.getByText(/Showing/)).toBeDefined();
    expect(screen.getByText('26')).toBeDefined();
    expect(screen.getByText('50')).toBeDefined();
    expect(screen.getByText('213')).toBeDefined();

    const nextBtn = screen.getByRole('button', { name: 'Next page' });
    fireEvent.click(nextBtn);
    expect(pageChangeSpy).toHaveBeenCalledWith(3);
  });

  it('Toolbar: search debounces 300ms before calling onChange', () => {
    vi.useFakeTimers();
    const searchSpy = vi.fn();

    render(
      <Toolbar
        search={{
          value: '',
          onChange: searchSpy,
          placeholder: 'Search items...',
        }}
      />,
    );

    const input = screen.getByPlaceholderText('Search items...');
    fireEvent.change(input, { target: { value: 'mug' } });

    // Not called immediately
    expect(searchSpy).not.toHaveBeenCalled();

    // Advance 299ms: still not called
    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(searchSpy).not.toHaveBeenCalled();

    // Advance 1ms more: called once with 'mug'
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(searchSpy).toHaveBeenCalledTimes(1);
    expect(searchSpy).toHaveBeenCalledWith('mug');
  });

  it('Sparkline: values=[0,0,0] renders without NaN in points attribute', () => {
    const { container } = render(<Sparkline values={[0, 0, 0]} label="Sales trend" />);
    const polyline = container.querySelector('polyline');
    expect(polyline).not.toBeNull();
    const points = polyline?.getAttribute('points');
    expect(points).toBeDefined();
    expect(points).not.toContain('NaN');
  });

  it('JsonViewer: value={{ a: 1 }} renders summary and pre contains "a": 1', () => {
    render(<JsonViewer value={{ a: 1 }} />);
    expect(screen.getByText('Raw JSON')).toBeDefined();
    const pre = screen.getByText(/"a":\s*1/);
    expect(pre).toBeDefined();
  });

  it('UnsavedChangesBar: dirty renders "Unsaved changes" and pressing Ctrl+S calls onSave', () => {
    const saveSpy = vi.fn();
    const discardSpy = vi.fn();

    render(
      <UnsavedChangesBar
        dirty={true}
        onSave={saveSpy}
        onDiscard={discardSpy}
      />,
    );

    expect(screen.getByText('Unsaved changes')).toBeDefined();

    // Fire Ctrl+S
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    expect(saveSpy).toHaveBeenCalledTimes(1);
  });
});
