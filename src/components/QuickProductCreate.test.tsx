import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LazyQuickProductCreate } from './LazyQuickCreate';
import { QuickProductCreate } from './QuickProductCreate';
const create = vi.hoisted(() => vi.fn());
vi.mock('@core/api/productApi', () => ({
  useCreateProductMutation: () => [create, { isLoading: false }],
}));
vi.mock('./CategoryPicker', () => ({ CategoryPicker: () => null }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it('creates product, rate, cost and opening quantity in one request and returns the saved variant', async () => {
  create.mockReturnValue({
    unwrap: () => Promise.resolve({ data: { id: '3', name: 'Tea', variants: [{ id: '4' }] } }),
  });
  const created = vi.fn();
  const close = vi.fn();
  render(<QuickProductCreate initialName="Tea" onCreated={created} onClose={close} />);
  fireEvent.change(screen.getByLabelText('products.sellingPriceLabel'), {
    target: { value: '100' },
  });
  fireEvent.change(screen.getByLabelText('products.purchaseCostLabel'), {
    target: { value: '80' },
  });
  fireEvent.change(screen.getByLabelText('billing.unknownBarcode.openingStock'), {
    target: { value: '5' },
  });
  fireEvent.click(screen.getByText('common.save'));
  await waitFor(() =>
    expect(created).toHaveBeenCalledWith(
      expect.objectContaining({ id: '4', price: 100, available_quantity: 5 })
    )
  );
  expect(create).toHaveBeenCalledOnce();
  expect(create.mock.calls[0][0].initial_variant).toMatchObject({
    purchase_price: 80,
    price: 100,
    opening_quantity: 5,
  });
  expect(close).toHaveBeenCalledOnce();
});
it('does not add a product to the bill when saving fails', async () => {
  create.mockReturnValue({ unwrap: () => Promise.reject(new Error('Failed')) });
  const created = vi.fn();
  const close = vi.fn();
  render(<QuickProductCreate initialName="Tea" onCreated={created} onClose={close} />);
  fireEvent.change(screen.getByLabelText('products.sellingPriceLabel'), {
    target: { value: '100' },
  });
  fireEvent.click(screen.getByText('common.save'));
  await screen.findByRole('alert');
  expect(created).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});

vi.mock('@components/Input', () => ({
  Input: ({
    label,
    value,
    onChange,
    disabled,
    error,
  }: {
    label: string;
    value: string;
    onChange: (v: string) => void;
    disabled?: boolean;
    error?: string;
  }) => (
    <label>
      {label}
      <input
        aria-label={label}
        aria-invalid={Boolean(error)}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
      {error && <span>{error}</span>}
    </label>
  ),
}));

it('keeps a lazy quick-create form local while multiple financial or stock values are invalid, then transmits the corrected opening variant', async () => {
  const created = vi.fn(),
    close = vi.fn(),
    focus = vi.fn();
  create.mockReturnValue({
    unwrap: async () => ({
      data: { id: '3', name: 'Rice', variants: [{ id: '4', sku: 'BAS-4' }] },
    }),
  });
  render(
    <LazyQuickProductCreate
      initialName=" Rice "
      onClose={close}
      onCreated={created}
      focusName={focus}
    />
  );
  const selling = await screen.findByLabelText('products.sellingPriceLabel');
  const purchase = screen.getByLabelText('products.purchaseCostLabel');
  const mrp = screen.getByLabelText('products.mrpPriceLabel');
  const extra = screen.getByLabelText('products.extraCostLabel');
  const stock = screen.getByLabelText('billing.unknownBarcode.openingStock');
  const typeInto = (field: HTMLElement, value: string) =>
    fireEvent.change(field, { target: { value } });
  const submit = screen.getByRole('button', { name: 'common.save' });
  expect(focus).toHaveBeenCalled();
  typeInto(selling, '20');
  typeInto(mrp, '16');
  typeInto(purchase, '-1');
  typeInto(extra, '0.001');
  typeInto(stock, '1.5');
  fireEvent.click(submit);
  expect(create).not.toHaveBeenCalled();
  expect(screen.getByText('products.mrpBelowSellingPrice')).toBeTruthy();
  expect(screen.getByText('validation.nonNegativeWholeNumber')).toBeTruthy();
  typeInto(mrp, '20.001');
  fireEvent.click(submit);
  expect(create).not.toHaveBeenCalled();
  typeInto(mrp, '25');
  typeInto(purchase, '12.50');
  typeInto(extra, '1.75');
  typeInto(stock, '4');
  expect((screen.getByLabelText('products.totalCostLabel') as HTMLInputElement).value).toBe(
    '14.25'
  );
  fireEvent.click(submit);
  await waitFor(() =>
    expect(created).toHaveBeenCalledWith(
      expect.objectContaining({ sku: 'BAS-4', available_quantity: 4 })
    )
  );
  expect(create.mock.calls[0][0].initial_variant).toMatchObject({
    price: 20,
    mrp_price: 25,
    purchase_price: 12.5,
    additional_cost_per_unit: 1.75,
    opening_quantity: 4,
  });
  expect(close).toHaveBeenCalledOnce();
});
