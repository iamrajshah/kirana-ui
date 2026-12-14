import React, { type PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AddCategoryModal } from '../../components/AddCategoryModal';
import { UsersPage } from './UsersPage';
import { CategoriesPage } from '../categories/CategoriesPage';
const f = vi.hoisted(() => ({
  t: (key: string) => key,
  write: true,
  users: vi.fn(),
  categories: vi.fn(),
  createUser: vi.fn(),
  updateStatus: vi.fn(),
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
  setCategoryStatus: vi.fn(),
  retry: vi.fn(),
}));
vi.mock('@core/commercial/useDeviceWriteAccess', () => ({ useDeviceWriteAccess: () => f.write }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: f.t }) }));
vi.mock('@components/Navbar', () => ({ Navbar: () => null }));
vi.mock('@core/api/categoryApi', () => ({
  useGetCategoriesQuery: f.categories,
  useCreateCategoryMutation: () => [f.createCategory, {}],
  useUpdateCategoryMutation: () => [f.updateCategory, {}],
  useUpdateCategoryStatusMutation: () => [f.setCategoryStatus, {}],
}));
vi.mock('@core/api/userApi', () => ({
  useGetUsersQuery: f.users,
  useCreateUserMutation: () => [f.createUser, {}],
  useUpdateUserStatusMutation: () => [f.updateStatus, {}],
}));
vi.mock('@components/Input', () => ({
  Input: ({
    value,
    label,
    onChange,
    error,
  }: {
    value: string;
    label: string;
    onChange: (text: string) => void;
    error?: string;
  }) => (
    <>
      <label>
        {label}
        <input value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
      {error && <span>{error}</span>}
    </>
  ),
}));
vi.mock('@components/Select', () => ({
  Select: ({
    value,
    label,
    onChange,
    options,
  }: {
    value: string;
    label: string;
    onChange: (v: string) => void;
    options: { label: string; value: string }[];
  }) => (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  ),
}));
vi.mock('@ionic/react', () => {
  const C = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: C,
    IonContent: C,
    IonList: C,
    IonItem: C,
    IonLabel: C,
    IonCard: C,
    IonToolbar: C,
    IonHeader: C,
    IonTitle: C,
    IonButtons: C,
    IonFooter: C,
    IonBadge: C,
    IonIcon: () => null,
    IonSpinner: () => null,
    IonButton: ({ children, onClick, disabled }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
      <button type="button" onClick={onClick} disabled={disabled}>
        {children}
      </button>
    ),
    IonModal: ({ isOpen, children }: PropsWithChildren<{ isOpen: boolean }>) =>
      isOpen ? <div role="dialog">{children}</div> : null,
    IonToggle: ({
      checked,
      disabled,
      onIonChange,
    }: {
      checked: boolean;
      disabled?: boolean;
      onIonChange: () => void;
    }) => <input type="checkbox" checked={checked} disabled={disabled} onChange={onIonChange} />,
    IonToast: ({
      isOpen,
      onDidDismiss,
      message,
    }: {
      isOpen: boolean;
      onDidDismiss: () => void;
      message: string;
    }) =>
      isOpen ? (
        <div role="status">
          {message}
          <button type="button" onClick={onDidDismiss}>
            Dismiss notice
          </button>
        </div>
      ) : null,
  };
});
const btn = (name: string) => screen.getByRole('button', { name });
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const ok = { unwrap: () => Promise.resolve({}) };
const fail = (error: unknown) => ({ unwrap: () => Promise.reject(error) });
beforeEach(() => {
  vi.resetAllMocks();
  f.write = true;
  f.users.mockReturnValue({
    data: {
      data: [
        { id: '1', name: 'Owner', roles: ['OWNER'], phone: '1', is_active: true },
        {
          id: '2',
          name: 'Cashier',
          roles: ['CASHIER'],
          phone: '2',
          email: 'cashier@example.test',
          is_active: false,
        },
      ],
    },
    refetch: f.retry,
  });
  f.categories.mockReturnValue({
    data: {
      data: [
        {
          id: 42,
          name: 'Grains',
          is_active: false,
          default_hsn_code: '1006',
          default_gst_percent: 0,
        },
      ],
    },
    refetch: f.retry,
  });
  for (const m of [
    f.createUser,
    f.updateStatus,
    f.createCategory,
    f.updateCategory,
    f.setCategoryStatus,
  ])
    m.mockReturnValue(ok);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it('validates new staff credentials and role before creating the account, and preserves the form when the server declines', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<UsersPage />);
  fireEvent.click(btn('users.addUser'));
  const save = btn('users.createUser');
  fireEvent.click(save);
  expect(screen.getByRole('status').textContent).toContain('users.nameRequired');
  change('users.userName', 'Shop Manager');
  fireEvent.click(save);
  expect(screen.getByRole('status').textContent).toContain('users.phoneRequired');
  change('users.userPhone', '9870000000');
  change('users.password', 'short');
  fireEvent.click(save);
  expect(screen.getByRole('status').textContent).toContain('users.passwordRequirement');
  expect(f.createUser).not.toHaveBeenCalled();
  change('users.password', 'ExamplePass123');
  change('users.userEmail', ' manager@example.test ');
  change('users.role', 'MANAGER');
  f.createUser.mockReturnValueOnce(fail({ data: { message: 'Phone already registered' } }));
  fireEvent.click(save);
  await screen.findByText('Phone already registered');
  expect(log).toHaveBeenCalledOnce();
  fireEvent.click(btn('Dismiss notice'));
  fireEvent.click(save);
  await screen.findByText('users.userCreated');
  expect(f.createUser).toHaveBeenLastCalledWith({
    name: 'Shop Manager',
    phone: '9870000000',
    email: 'manager@example.test',
    password: 'ExamplePass123',
    role: 'MANAGER',
  });
  fireEvent.click(btn('Dismiss notice'));
  fireEvent.click(btn('users.addUser'));
  expect((screen.getByLabelText('users.role') as HTMLSelectElement).value).toBe('CASHIER');
  expect((screen.getByLabelText('users.password') as HTMLInputElement).value).toBe('');
});
it('preserves staff status when a request fails, and disables all staff changes on a read-only device', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  f.updateStatus.mockReturnValueOnce(fail({ status: 503 }));
  const view = render(<UsersPage />);
  fireEvent.click(screen.getAllByRole('checkbox')[1]);
  await screen.findByText('users.failedToUpdateUserStatus');
  expect(f.updateStatus).toHaveBeenCalledWith({ id: '2', is_active: true });
  f.write = false;
  view.rerender(<UsersPage />);
  expect(btn('users.addUser').hasAttribute('disabled')).toBe(true);
  expect(screen.getAllByRole('checkbox').every((box) => box.hasAttribute('disabled'))).toBe(true);
  f.users.mockReturnValue({ isLoading: true });
  view.rerender(<UsersPage />);
  expect(screen.getByText('common.loading')).toBeTruthy();
  f.users.mockReturnValue({ isError: true, refetch: f.retry });
  view.rerender(<UsersPage />);
  fireEvent.click(btn('common.retry'));
  expect(f.retry).toHaveBeenCalledOnce();
});
it('validates category name, HSN and GST independently and creates the accepted tax defaults', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  f.createCategory.mockReturnValueOnce(fail(new Error('Cannot create category')));
  render(<CategoriesPage />);
  fireEvent.click(btn('categories.add'));
  change('taxFields.hsnCode', '12X');
  change('products.gstLabel', '101');
  fireEvent.click(btn('categories.create'));
  for (const message of [
    'categories.nameRequired',
    'taxFields.hsnCodeInvalid',
    'taxWorkspace.invalid',
  ])
    expect(screen.getByText(message)).toBeTruthy();
  expect(f.createCategory).not.toHaveBeenCalled();
  change('categories.name', 'A'.repeat(101));
  fireEvent.click(btn('categories.create'));
  expect(screen.getByText('validation.textLength')).toBeTruthy();
  change('categories.name', ' Rice ');
  change('taxFields.hsnCode', '1006');
  change('products.gstLabel', '5');
  fireEvent.click(btn('categories.create'));
  await screen.findByRole('status');
  expect(screen.getByRole('dialog')).toBeTruthy();
  fireEvent.click(btn('Dismiss notice'));
  fireEvent.click(btn('categories.create'));
  await screen.findByText('categories.created');
  expect(f.createCategory).toHaveBeenLastCalledWith({
    name: 'Rice',
    default_hsn_code: '1006',
    default_gst_percent: 5,
  });
  expect(screen.queryByRole('dialog')).toBeNull();
});
it('keeps zero-rated categories editable and sends explicit nulls when an operator clears inherited tax fields', async () => {
  const view = render(<CategoriesPage />);
  fireEvent.click(btn('common.edit'));
  expect((screen.getByLabelText('products.gstLabel') as HTMLInputElement).value).toBe('0');
  change('products.gstLabel', '');
  change('taxFields.hsnCode', '');
  fireEvent.click(btn('categories.create'));
  await waitFor(() =>
    expect(f.updateCategory).toHaveBeenCalledWith({
      id: 42,
      name: 'Grains',
      default_hsn_code: null,
      default_gst_percent: null,
    })
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
  f.setCategoryStatus.mockReturnValueOnce(fail({ data: { message: 'Change unavailable' } }));
  fireEvent.click(screen.getByRole('checkbox'));
  await screen.findByText('Change unavailable');
  expect(f.setCategoryStatus).toHaveBeenCalledWith({ id: 42, is_active: true });
  f.categories.mockReturnValue({ isLoading: true });
  view.rerender(<CategoriesPage />);
  expect(screen.getByText('categories.loading')).toBeTruthy();
  f.categories.mockReturnValue({ isError: true, refetch: f.retry });
  view.rerender(<CategoriesPage />);
  fireEvent.click(btn('dashboard.retry'));
  expect(f.retry).toHaveBeenCalledOnce();
  f.categories.mockReturnValue({});
  view.rerender(<CategoriesPage />);
  expect(screen.getByText('categories.empty')).toBeTruthy();
});
it('displays historical category descriptions without offering a description field the API cannot save', () => {
  f.categories.mockReturnValue({
    data: {
      data: [{ id: 12, name: 'Imports', description: 'Historic category note', is_active: true }],
    },
  });
  render(<CategoriesPage />);
  expect(screen.getByText('Historic category note')).toBeTruthy();
  fireEvent.click(btn('common.edit'));
  expect(screen.queryByLabelText('categories.optionalDescription')).toBeNull();
  expect(screen.getByLabelText('categories.name')).toBeTruthy();
});
it('creates a category from the product picker using the same supported fields and resets its draft after dismissal', async () => {
  const created = vi.fn();
  const onDismiss = vi.fn();
  const returned = { id: 4, name: 'Packaged goods', is_active: true };
  f.createCategory.mockReturnValue({ unwrap: () => Promise.resolve({ data: returned }) });
  const view = render(
    <AddCategoryModal isOpen onDidDismiss={onDismiss} onCategoryCreated={created} />
  );
  expect(screen.queryByLabelText('categories.optionalDescription')).toBeNull();
  fireEvent.click(btn('categories.create'));
  expect(screen.getByText('categories.nameRequired')).toBeTruthy();
  change('categories.name', ' Packaged goods ');
  change('taxFields.hsnCode', '1905');
  change('products.gstLabel', '0');
  fireEvent.click(btn('categories.create'));
  await waitFor(() => expect(created).toHaveBeenCalledWith(returned));
  expect(f.createCategory).toHaveBeenLastCalledWith({
    name: 'Packaged goods',
    default_gst_percent: 0,
    default_hsn_code: '1905',
  });
  view.rerender(<AddCategoryModal isOpen={false} onDidDismiss={onDismiss} />);
  view.rerender(<AddCategoryModal isOpen onDidDismiss={onDismiss} />);
  expect((screen.getByLabelText('categories.name') as HTMLInputElement).value).toBe('');
  expect(screen.queryByText('categories.nameRequired')).toBeNull();
});
