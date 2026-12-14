import React, { type PropsWithChildren } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { InventoryPage } from './InventoryPage';

const query = vi.hoisted(() => ({
  data: {
    data: [
      {
        variant_id: 'variant-1',
        quantity: 3,
        low_stock_threshold: 5,
        is_low_stock: true,
        variant: { sku: 'RICE-1', product: { name: 'Rice' } },
      },
    ],
    meta: { total: 1 },
  } as unknown,
  searchData: null as unknown,
  isError: false,
  failAtSkip: null as number | null,
  refetch: vi.fn(),
  args: vi.fn(),
  updateInventory: vi.fn(),
  reconcile: vi.fn(),
  push: vi.fn(),
}));

vi.mock('@core/commercial/useDeviceWriteAccess', () => ({ useDeviceWriteAccess: () => true }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router-dom', () => ({ useHistory: () => ({ push: query.push }) }));
vi.mock('@core/hooks', () => ({ useAppSelector: () => ({ roles: ['OWNER'] }) }));
vi.mock('@core/auth/authSlice', () => ({
  selectCurrentUser: vi.fn(),
  selectCommercialAccess: vi.fn(),
}));
vi.mock('@components/Navbar', () => ({ Navbar: () => null }));
vi.mock('@core/api/inventoryApi', () => ({
  useGetInventoryQuery: (args: unknown) => {
    query.args(args);
    const failed = query.isError || query.failAtSkip === (args as { skip: number }).skip;
    const response =
      (args as { search?: string }).search && query.searchData ? query.searchData : query.data;
    return {
      ...query,
      currentData: failed ? undefined : response,
      isError: failed,
      isLoading: false,
      isFetching: false,
    };
  },
  useReconcileStockCountMutation: () => [query.reconcile, { isLoading: false }],
  useUpdateInventoryMutation: () => [query.updateInventory, { isLoading: false }],
}));
vi.mock('@components', () => ({
  SearchBar: ({ onChange }: { onChange: (value: string) => void }) => (
    <input aria-label="search" onChange={(event) => onChange(event.target.value)} />
  ),
  Loading: () => <div>loading</div>,
  EmptyState: ({ message }: { message: string }) => <div>{message}</div>,
  Input: ({
    label,
    value,
    onChange,
  }: {
    label: string;
    value?: string;
    onChange?: (value: string) => void;
  }) => (
    <input aria-label={label} value={value} onChange={(event) => onChange?.(event.target.value)} />
  ),
  Button: ({
    children,
    onClick,
    disabled,
  }: PropsWithChildren<{ onClick?: () => void; disabled?: boolean }>) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));
vi.mock('@ionic/react', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: Container,
    IonContent: Container,
    IonList: Container,
    IonItem: Container,
    IonLabel: Container,
    IonBadge: Container,
    IonIcon: Container,
    IonModal: ({ children, isOpen }: { children?: React.ReactNode; isOpen?: boolean }) =>
      isOpen ? <div>{children}</div> : null,
    IonButtons: Container,
    IonToast: ({
      isOpen,
      message,
      onDidDismiss,
    }: {
      isOpen: boolean;
      message: string;
      onDidDismiss: () => void;
    }) =>
      isOpen ? (
        <div role="status">
          {message}
          <button type="button" onClick={onDidDismiss}>
            Dismiss
          </button>
        </div>
      ) : null,
    IonHeader: Container,
    IonToolbar: Container,
    IonTitle: Container,
    IonListHeader: Container,
    IonInfiniteScroll: ({
      children,
      onIonInfinite,
      disabled,
    }: PropsWithChildren<{ onIonInfinite?: (event: CustomEvent) => void; disabled?: boolean }>) => (
      <button
        aria-label="load-more"
        disabled={disabled}
        onClick={() => onIonInfinite?.({ target: { complete: vi.fn() } } as unknown as CustomEvent)}
      >
        {children}
      </button>
    ),
    IonInfiniteScrollContent: Container,
    IonButton: ({
      children,
      onClick,
      ...props
    }: PropsWithChildren<{ onClick?: () => void; 'aria-label'?: string }>) => (
      <button onClick={onClick} aria-label={props['aria-label']}>
        {children}
      </button>
    ),
  };
});

beforeEach(() => {
  query.data = {
    data: [
      {
        variant_id: 'variant-1',
        quantity: 3,
        low_stock_threshold: 5,
        is_low_stock: true,
        variant: { sku: 'RICE-1', product: { name: 'Rice' } },
      },
    ],
    meta: { total: 1 },
  };
  query.searchData = null;
  query.isError = false;
  query.failAtSkip = null;
  query.refetch.mockClear();
  query.args.mockClear();
  query.updateInventory.mockReset();
  query.updateInventory.mockReturnValue({
    unwrap: () => Promise.resolve({ data: { variant_id: 'variant-1', quantity: 4 } }),
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('keeps a low-stock item editable with a named visible action', () => {
  render(<InventoryPage />);
  expect(screen.getByText('inventory.lowStockWarning')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
  expect(screen.getByText('inventory.updateInventoryTitle')).toBeTruthy();
});

it('shows physical and saleable stock separately and edits only physical on-hand stock', async () => {
  query.data = {
    data: [
      {
        variant_id: 'variant-1',
        quantity: 100,
        physical_quantity: 100,
        saleable_quantity: 90,
        low_stock_threshold: 5,
        is_low_stock: false,
        variant: { sku: 'RICE-1', product: { name: 'Rice' } },
      },
    ],
    meta: { total: 1 },
  };
  render(<InventoryPage />);

  expect(screen.getByText('inventory.physicalOnHand')).toBeTruthy();
  expect(screen.getByText('inventory.saleableStock')).toBeTruthy();
  expect(screen.getByText('100')).toBeTruthy();
  expect(screen.getByText('90')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
  expect(screen.getByText('inventory.saleableAfterExpiry')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'inventory.updateInventoryButton' }));

  await waitFor(() =>
    expect(query.updateInventory).toHaveBeenCalledWith({
      variant_id: 'variant-1',
      quantity: 100,
      low_stock_threshold: 5,
    })
  );
});

it('filters the loaded inventory locally before sending a debounced search request', () => {
  vi.useFakeTimers();
  render(<InventoryPage />);
  fireEvent.change(screen.getByRole('textbox', { name: 'search' }), {
    target: { value: 'salt' },
  });
  expect(screen.getByText('inventory.noInventoryItems')).toBeTruthy();
  expect(query.args.mock.calls.every(([args]) => !('search' in (args as object)))).toBe(true);

  act(() => vi.advanceTimersByTime(300));
  expect(query.args).toHaveBeenLastCalledWith({ skip: 0, take: 50, search: 'salt' });
});

it('keeps a server-returned brand or packaging match visible', () => {
  vi.useFakeTimers();
  const brandSearchResult = {
    data: [
      {
        variant_id: 'variant-2',
        quantity: 8,
        low_stock_threshold: 2,
        is_low_stock: false,
        variant: {
          sku: 'SKU-2',
          brand: 'Harvest Gold',
          packaging: 'POUCH',
          product: { name: 'Atta' },
        },
      },
    ],
    meta: { total: 1 },
  };
  query.data = brandSearchResult;
  query.searchData = { ...brandSearchResult, data: [...brandSearchResult.data] };
  render(<InventoryPage />);

  fireEvent.change(screen.getByRole('textbox', { name: 'search' }), {
    target: { value: 'harvest' },
  });
  expect(screen.getByText('Atta')).toBeTruthy();

  act(() => vi.advanceTimersByTime(300));
  expect(query.args).toHaveBeenLastCalledWith({ skip: 0, take: 50, search: 'harvest' });
  expect(screen.getByText('Atta')).toBeTruthy();
});

it('loads inventory in 50-row pages', async () => {
  query.data = {
    data: [
      {
        variant_id: 'variant-1',
        quantity: 3,
        low_stock_threshold: 5,
        is_low_stock: true,
        variant: { sku: 'RICE-1', product: { name: 'Rice' } },
      },
    ],
    meta: { total: 100 },
  };
  render(<InventoryPage />);

  fireEvent.click(screen.getByRole('button', { name: 'load-more' }));
  await waitFor(() => expect(query.args).toHaveBeenLastCalledWith({ skip: 50, take: 50 }));
});

it('restarts the ordered inventory window after editing from a later page', async () => {
  query.data = {
    data: [
      {
        variant_id: 'variant-1',
        quantity: 3,
        low_stock_threshold: 5,
        is_low_stock: true,
        variant: { sku: 'RICE-1', product: { name: 'Rice' } },
      },
    ],
    meta: { total: 100 },
  };
  render(<InventoryPage />);

  fireEvent.click(screen.getByRole('button', { name: 'load-more' }));
  await waitFor(() => expect(query.args).toHaveBeenLastCalledWith({ skip: 50, take: 50 }));

  fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
  fireEvent.click(screen.getByRole('button', { name: 'inventory.updateInventoryButton' }));

  await waitFor(() => expect(query.updateInventory).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(query.args).toHaveBeenLastCalledWith({ skip: 0, take: 50 }));
});

it('keeps loaded inventory visible and offers retry when a later page fails', async () => {
  query.data = {
    data: [
      {
        variant_id: 'variant-1',
        quantity: 3,
        low_stock_threshold: 5,
        is_low_stock: true,
        variant: { sku: 'RICE-1', product: { name: 'Rice' } },
      },
    ],
    meta: { total: 100 },
  };
  query.failAtSkip = 50;
  render(<InventoryPage />);

  fireEvent.click(screen.getByRole('button', { name: 'load-more' }));
  expect(await screen.findByText('common.loadMoreError')).toBeTruthy();
  expect(screen.getByText('Rice')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
  expect(query.refetch).toHaveBeenCalledTimes(1);
});

it('offers retry when inventory cannot be loaded', () => {
  query.data = undefined;
  query.isError = true;
  render(<InventoryPage />);
  expect(screen.getByText('inventory.loadError')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
  expect(query.refetch).toHaveBeenCalledTimes(1);
});

it('submits an explicit count of zero and preserves entered counts if a revision changed', async () => {
  query.data = {
    data: [
      {
        variant_id: '41',
        version: 2,
        quantity: 3,
        low_stock_threshold: 5,
        variant: { sku: 'RICE', product: { name: 'Rice' } },
      },
      {
        variant_id: '42',
        version: 4,
        quantity: 6,
        low_stock_threshold: 5,
        variant: { sku: 'TEA', product: { name: 'Tea' } },
      },
    ],
    meta: { total: 2 },
  };
  query.reconcile.mockReturnValueOnce({ unwrap: () => Promise.reject({ status: 409 }) });
  render(<InventoryPage />);
  fireEvent.click(screen.getByRole('button', { name: 'inventory.stocktake' }));
  screen
    .getAllByRole('button', { name: 'inventory.addToStocktake' })
    .forEach((button) => fireEvent.click(button));
  const rice = screen.getByLabelText('Rice · RICE');
  const tea = screen.getByLabelText('Tea · TEA');
  const save = screen.getByRole('button', { name: 'inventory.confirmStocktake' });
  expect((save as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(rice, { target: { value: '0' } });
  fireEvent.change(tea, { target: { value: '7' } });
  fireEvent.change(screen.getByLabelText('inventory.countReason'), {
    target: { value: 'Cycle count' },
  });
  fireEvent.click(save);
  await waitFor(() => expect(query.refetch).toHaveBeenCalled());
  expect(query.reconcile).toHaveBeenCalledWith({
    reason: 'Cycle count',
    lines: [
      { variant_id: '41', expected_version: 2, quantity: 0 },
      { variant_id: '42', expected_version: 4, quantity: 7 },
    ],
  });
  expect((rice as HTMLInputElement).value).toBe('0');
  expect((tea as HTMLInputElement).value).toBe('7');
});
it('validates integer stock edits and refreshes a changed version instead of overwriting it', async () => {
  query.data = {
    data: [
      {
        variant_id: '45',
        version: 7,
        quantity: 2,
        physical_quantity: 4,
        saleable_quantity: 2,
        low_stock_threshold: 2,
        variant: { sku: 'P', product: { name: 'Pack' } },
      },
    ],
    meta: { total: 1 },
  };
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    render(<InventoryPage />);
    fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
    const quantity = screen.getByLabelText('inventory.physicalQuantityRequired');
    const threshold = screen.getByLabelText('inventory.lowStockThresholdLabel');
    const save = screen.getByRole('button', { name: 'inventory.updateInventoryButton' });
    expect((quantity as HTMLInputElement).value).toBe('4');
    fireEvent.change(screen.getByLabelText('inventory.countReason'), {
      target: { value: ' Shelf count ' },
    });
    fireEvent.change(quantity, { target: { value: '1.5' } });
    fireEvent.click(save);
    expect(await screen.findByText('inventory.validQuantityRequired')).toBeTruthy();
    expect(query.updateInventory).not.toHaveBeenCalled();
    fireEvent.change(quantity, { target: { value: '2' } });
    fireEvent.change(threshold, { target: { value: '-1' } });
    fireEvent.click(save);
    expect(await screen.findByText('inventory.validThresholdRequired')).toBeTruthy();
    fireEvent.change(threshold, { target: { value: '' } });
    query.updateInventory.mockReturnValueOnce({ unwrap: () => Promise.reject({ status: 409 }) });
    fireEvent.click(save);
    await screen.findByText('inventory.countConflict');
    expect(query.updateInventory).toHaveBeenCalledWith({
      variant_id: '45',
      quantity: 2,
      expected_version: 7,
      count_reason: 'Shelf count',
      low_stock_threshold: undefined,
    });
    expect(query.refetch).toHaveBeenCalledOnce();
    expect(screen.queryByLabelText('inventory.countReason')).toBeNull();
  } finally {
    err.mockRestore();
  }
});
it('removes a line from a stocktake and submits the observed quantity with its version and reason', async () => {
  query.data = {
    data: [
      {
        variant_id: '65',
        version: 2,
        quantity: 9,
        low_stock_threshold: 1,
        variant: { sku: 'R', product: { name: 'Rice' } },
      },
    ],
    meta: { total: 1 },
  };
  query.reconcile.mockReset().mockReturnValue({ unwrap: () => Promise.resolve({}) });
  render(<InventoryPage />);
  const btn = (name: string) => screen.getByRole('button', { name });
  fireEvent.click(btn('inventory.stocktake'));
  fireEvent.click(btn('inventory.addToStocktake'));
  fireEvent.click(btn('inventory.removeFromStocktake'));
  expect(screen.queryByLabelText('Rice · R')).toBeNull();
  fireEvent.click(btn('inventory.addToStocktake'));
  fireEvent.change(screen.getByLabelText('Rice · R'), { target: { value: '8' } });
  fireEvent.change(screen.getByLabelText('inventory.countReason'), {
    target: { value: ' Weekly count ' },
  });
  fireEvent.click(btn('inventory.confirmStocktake'));
  await waitFor(() => expect(query.refetch).toHaveBeenCalledOnce());
  expect(query.reconcile).toHaveBeenCalledWith({
    reason: 'Weekly count',
    lines: [{ variant_id: '65', quantity: 8, expected_version: 2 }],
  });
  expect(screen.queryByLabelText('Rice · R')).toBeNull();
});
