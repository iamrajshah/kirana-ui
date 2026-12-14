import React, { type PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ReplenishmentPanel } from './ReplenishmentPanel';
const f = vi.hoisted(() => ({ read: vi.fn(), retry: vi.fn(), close: vi.fn(), copy: vi.fn() }));
vi.mock('@core/api/inventoryApi', () => ({ useGetLowStockQuery: f.read }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: { product?: string; quantity?: string }) =>
      [key, values?.product, values?.quantity].filter(Boolean).join(' '),
  }),
}));
vi.mock('@components', () => ({
  Input: ({
    value,
    label,
    onChange,
  }: {
    value: string;
    label: string;
    onChange: (v: string) => void;
  }) => (
    <label>
      {label}
      <input value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  ),
  Button: ({ children, onClick }: PropsWithChildren<{ onClick: () => void }>) => (
    <button onClick={onClick}>{children}</button>
  ),
  Loading: () => <span role="status">loading</span>,
}));
const rows = Array.from({ length: 28 }, (_, i) => ({
  variant_id: String(i + 1),
  product_name: 'Product ' + (i + 1),
  sku: 'SKU-' + (i + 1),
  quantity: i,
  low_stock_threshold: 50,
}));
const btn = (name: string) => screen.getByRole('button', { name });
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
beforeEach(() => {
  vi.resetAllMocks();
  f.read.mockReturnValue({ data: { data: rows }, refetch: f.retry });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it('limits the visible rows while retaining a valid integer order plan across search, export, and clipboard failure', async () => {
  vi.stubGlobal(
    'navigator',
    Object.create(navigator, { clipboard: { value: { writeText: f.copy } } })
  );
  f.copy.mockRejectedValueOnce(new Error('Clipboard denied')).mockResolvedValue(undefined);
  render(<ReplenishmentPanel onClose={f.close} />);
  expect(screen.getByText('inventory.replenishment.limit')).toBeTruthy();
  expect(screen.queryByText('Product 28 · SKU-28')).toBeNull();
  change('inventory.replenishment.plannedUnits Product 1 · SKU-1', '4');
  change('inventory.replenishment.plannedUnits Product 2 · SKU-2', '1.2');
  change('inventory.replenishment.plannedUnits Product 3 · SKU-3', '2147483648');
  change('common.search', ' sku-28 ');
  expect(screen.getByText('Product 28 · SKU-28')).toBeTruthy();
  change('inventory.replenishment.plannedUnits Product 28 · SKU-28', '2');
  const plan = screen.getByLabelText('inventory.replenishment.list') as HTMLTextAreaElement;
  expect(plan.value.split('\n')).toEqual([
    'inventory.replenishment.planLine Product 1 (SKU-1) 4',
    'inventory.replenishment.planLine Product 28 (SKU-28) 2',
  ]);
  fireEvent.click(btn('inventory.replenishment.copy'));
  await waitFor(() => expect(f.copy).toHaveBeenCalledWith(plan.value));
  fireEvent.click(btn('inventory.replenishment.copy'));
  await screen.findByRole('button', { name: 'inventory.replenishment.copied' });
  change('common.search', 'missing');
  expect(screen.getByText('inventory.replenishment.empty')).toBeTruthy();
  fireEvent.click(btn('common.close'));
  expect(f.close).toHaveBeenCalledOnce();
});
it('retries failed low-stock retrieval, handles missing optional names and SKUs, and leaves a readable plan when clipboard is unavailable', () => {
  f.read
    .mockReturnValueOnce({ isLoading: true })
    .mockReturnValueOnce({ isError: true, refetch: f.retry })
    .mockReturnValue({
      data: { data: [{ variant_id: 'unlabelled', low_stock_threshold: 1, quantity: 3 }] },
    });
  const view = render(<ReplenishmentPanel onClose={f.close} />);
  expect(screen.getByRole('status')).toBeTruthy();
  view.rerender(<ReplenishmentPanel onClose={f.close} />);
  fireEvent.click(btn('common.retry'));
  expect(f.retry).toHaveBeenCalledOnce();
  view.rerender(<ReplenishmentPanel onClose={f.close} />);
  change('common.search', 'unlabelled');
  change('inventory.replenishment.plannedUnits unlabelled', '2');
  expect((screen.getByLabelText('inventory.replenishment.list') as HTMLTextAreaElement).value).toBe(
    'inventory.replenishment.planLine unlabelled 2'
  );
  expect(screen.queryByRole('button', { name: 'inventory.replenishment.copy' })).toBeNull();
});
