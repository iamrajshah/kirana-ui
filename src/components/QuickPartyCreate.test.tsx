// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LazyQuickPartyCreate } from './LazyQuickCreate';
import { QuickPartyCreate } from './QuickPartyCreate';
const api = vi.hoisted(() => ({
  customer: vi.fn(),
  supplier: vi.fn(),
  customerState: { isLoading: false, error: undefined as unknown },
  supplierState: { isLoading: false, error: undefined as unknown },
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@core/api/customerApi', () => ({
  useCreateCustomerMutation: () => [
    (args: unknown) => ({ unwrap: () => api.customer(args) }),
    api.customerState,
  ],
}));
vi.mock('@core/api/supplierApi', () => ({
  useCreateSupplierMutation: () => [
    (args: unknown) => ({ unwrap: () => api.supplier(args) }),
    api.supplierState,
  ],
}));
beforeEach(() => {
  vi.resetAllMocks();
  Object.assign(api.customerState, { isLoading: false, error: undefined });
  Object.assign(api.supplierState, { isLoading: false, error: undefined });
});
afterEach(cleanup);
it.each([
  ['customer', 'customers.customerName'],
  ['supplier', 'suppliers.supplierName'],
] as const)(
  'creates a %s only after name and phone validate and reports the saved party',
  async (kind, label) => {
    const created = vi.fn();
    const cancel = vi.fn();
    const focus = vi.fn();
    const party = { id: '31', name: 'Market', phone: '9998887766' };
    api[kind].mockResolvedValue({ data: party });
    render(
      <LazyQuickPartyCreate kind={kind} focusName={focus} onClose={cancel} onCreated={created} />
    );
    const name = await screen.findByRole('textbox', { name: label });
    const phone = screen.getByRole('textbox', { name: 'customers.customerPhone' });
    expect(focus).toHaveBeenCalledWith(name);
    const save = screen.getByRole('button', { name: 'common.save' });
    fireEvent.click(save);
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(phone.getAttribute('aria-invalid')).toBe('true');
    expect(api[kind]).not.toHaveBeenCalled();
    fireEvent.change(name, { target: { value: '  Market  ' } });
    fireEvent.change(phone, { target: { value: '9998887766' } });
    fireEvent.click(save);
    await waitFor(() => expect(created).toHaveBeenCalledWith(party));
    expect(api[kind]).toHaveBeenCalledWith({ name: 'Market', phone: '9998887766' });
    expect((name as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
    expect(cancel).toHaveBeenCalledOnce();
  }
);
it('keeps an unsuccessful phone entry editable and associates server validation with the phone field', async () => {
  api.supplierState.error = { data: { errors: { phone: ['Already registered'] } } };
  api.supplier.mockRejectedValue({ data: { message: 'Duplicate supplier' } });
  const created = vi.fn();
  render(
    <QuickPartyCreate kind="supplier" focusName={vi.fn()} onClose={vi.fn()} onCreated={created} />
  );
  const name = screen.getByRole('textbox', { name: 'suppliers.supplierName' });
  const phone = screen.getByRole('textbox', { name: /customers.customerPhone/ });
  expect(document.getElementById(phone.getAttribute('aria-describedby')!)?.textContent).toBe(
    'Already registered'
  );
  fireEvent.change(name, { target: { value: 'Market' } });
  fireEvent.change(phone, { target: { value: '1234567890' } });
  fireEvent.click(screen.getByText('common.save'));
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Duplicate supplier');
  expect((name as HTMLInputElement).value).toBe('Market');
  expect(created).not.toHaveBeenCalled();
});
it('prevents duplicate submissions and cancelling while the current save is pending', () => {
  api.customerState.isLoading = true;
  render(
    <QuickPartyCreate kind="customer" focusName={vi.fn()} onClose={vi.fn()} onCreated={vi.fn()} />
  );
  const [name, phone] = screen.getAllByRole('textbox');
  fireEvent.change(name, { target: { value: 'Name' } });
  fireEvent.change(phone, { target: { value: '1234567890' } });
  const save = screen.getByText('common.save') as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  expect((screen.getByText('common.cancel') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.submit(save.closest('form')!);
  expect(api.customer).not.toHaveBeenCalled();
});
