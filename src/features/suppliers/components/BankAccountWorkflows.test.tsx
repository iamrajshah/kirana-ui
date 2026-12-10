import React, { type PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BankAccountModal } from './BankAccountModal';
import { BankAccountFormModal } from './BankAccountFormModal';
import { PrimaryBankAccountCard } from './PrimaryBankAccountCard';
import type { BankAccount } from '../../../core/api/supplierApi';
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@ionic/react', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonModal: ({ children, isOpen }: PropsWithChildren<{ isOpen: boolean }>) =>
      isOpen ? <div role="dialog">{children}</div> : null,
    IonHeader: Box,
    IonToolbar: Box,
    IonTitle: Box,
    IonButtons: Box,
    IonContent: Box,
    IonIcon: () => null,
    IonItem: Box,
    IonCard: Box,
    IonCardContent: Box,
    IonLabel: Box,
    IonBadge: Box,
    IonList: Box,
    IonButton: ({
      children,
      disabled,
      onClick,
      title,
    }: PropsWithChildren<{ disabled?: boolean; onClick?: () => void; title?: string }>) => (
      <button disabled={disabled} title={title} onClick={onClick}>
        {children}
      </button>
    ),
    IonCheckbox: ({
      checked,
      onIonChange,
    }: {
      checked: boolean;
      onIonChange: (v: { detail: { checked: boolean } }) => void;
    }) => (
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onIonChange({ detail: { checked: e.target.checked } })}
      />
    ),
  };
});
vi.mock('../../../components', () => ({
  Input: ({
    label,
    value,
    onChange,
    error,
  }: {
    label: string;
    value: string;
    onChange: (v: string) => void;
    error?: string;
  }) => (
    <label>
      {label}
      <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
      <span>{error}</span>
    </label>
  ),
  Select: ({
    label,
    value,
    options,
    onChange,
  }: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onChange: (v: string) => void;
  }) => (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => (
        <option value={o.value} key={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
  EmptyState: ({ message }: { message: string }) => <span>{message}</span>,
  Button: ({ children, onClick }: PropsWithChildren<{ onClick: () => void }>) => (
    <button onClick={onClick}>{children}</button>
  ),
}));
afterEach(cleanup);
const account: BankAccount = {
  id: 'bank1',
  tenant_id: 't',
  supplier_id: 's',
  account_holder_name: 'Fixture Supplier',
  bank_name: 'Fixture Bank',
  account_number: '****0017',
  ifsc_code: 'TEST0000001',
  branch_name: 'North',
  account_type: 'CURRENT',
  is_primary: true,
  is_active: true,
  created_at: '2026-01-01',
  updated_at: '2026-01-01',
};
const secondary = {
  ...account,
  id: 'bank2',
  bank_name: 'Second Test Bank',
  is_primary: false,
  branch_name: null,
  account_type: null,
};
function field(key: string, value: string) {
  fireEvent.change(screen.getByLabelText('foundation.bank.' + key), { target: { value } });
}
it('validates each required account field, normalises the IFSC and records a complete new primary-account draft', () => {
  const submit = vi.fn();
  render(<BankAccountFormModal isOpen onClose={vi.fn()} onSubmit={submit} isLoading={false} />);
  const save = screen.getByRole('button', { name: 'foundation.bank.addAccount' });
  fireEvent.click(save);
  for (const error of ['holderRequired', 'bankRequired', 'numberRequired', 'ifscRequired'])
    expect(screen.getByText('foundation.bank.' + error)).toBeTruthy();
  field('accountHolder', 'Fixture Supplier');
  field('bankName', 'Fixture Bank');
  field('accountNumber', '00000017');
  field('ifscCode', 'invalid');
  fireEvent.click(save);
  expect(screen.getByText('foundation.bank.ifscInvalid')).toBeTruthy();
  expect(submit).not.toHaveBeenCalled();
  field('ifscCode', 'test0000001');
  field('branchOptional', 'North');
  field('typeOptional', 'CURRENT');
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.getByText('foundation.bank.defaultHint')).toBeTruthy();
  fireEvent.click(save);
  expect(submit).toHaveBeenCalledWith({
    account_holder_name: 'Fixture Supplier',
    bank_name: 'Fixture Bank',
    account_number: '00000017',
    ifsc_code: 'TEST0000001',
    account_type: 'CURRENT',
    branch_name: 'North',
    is_primary: true,
  });
});
it('keeps the masked account number out of an edit unless an operator enters its replacement', () => {
  const submit = vi.fn();
  const page = render(
    <BankAccountFormModal
      isOpen
      editingAccount={account}
      onClose={vi.fn()}
      onSubmit={submit}
      isLoading={false}
    />
  );
  expect(
    (screen.getByLabelText('foundation.bank.accountNumberKeep') as HTMLInputElement).value
  ).toBe('');
  const save = screen.getByRole('button', { name: 'foundation.bank.updateAccount' });
  fireEvent.click(save);
  expect(submit.mock.calls[0][0]).not.toHaveProperty('account_number');
  field('accountNumberKeep', '00000019');
  fireEvent.click(save);
  expect(submit.mock.calls[1][0].account_number).toBe('00000019');
  page.rerender(
    <BankAccountFormModal
      isOpen
      editingAccount={secondary}
      onClose={vi.fn()}
      onSubmit={submit}
      isLoading={false}
    />
  );
  expect((screen.getByLabelText('foundation.bank.typeOptional') as HTMLSelectElement).value).toBe(
    ''
  );
});
it('distinguishes the primary account from alternate accounts and sends actionable rows to their own callbacks', () => {
  const handlers = {
    onAddClick: vi.fn(),
    onEditClick: vi.fn(),
    onDeleteClick: vi.fn(),
    onSetPrimaryClick: vi.fn(),
    onClose: vi.fn(),
  };
  const page = render(<BankAccountModal isOpen bankAccounts={[]} supplierId="s" {...handlers} />);
  fireEvent.click(screen.getByRole('button', { name: 'foundation.bank.addAccount' }));
  expect(handlers.onAddClick).toHaveBeenCalledOnce();
  page.rerender(
    <BankAccountModal isOpen bankAccounts={[account, secondary]} supplierId="s" {...handlers} />
  );
  expect(screen.getByText('foundation.bank.primaryAccount')).toBeTruthy();
  expect(screen.getByText('Second Test Bank')).toBeTruthy();
  fireEvent.click(screen.getByTitle('foundation.bank.setPrimary'));
  fireEvent.click(screen.getByTitle('common.edit'));
  fireEvent.click(screen.getByTitle('foundation.bank.deactivate'));
  for (const callback of [handlers.onSetPrimaryClick, handlers.onEditClick, handlers.onDeleteClick])
    expect(callback).toHaveBeenCalledWith(secondary);
});
it('lets an authorized operator manage a masked primary account and presents a read-only state to a viewer', () => {
  const manage = vi.fn(),
    add = vi.fn();
  const page = render(
    <PrimaryBankAccountCard
      bankAccount={null}
      onManageClick={manage}
      onAddClick={add}
      hasPermission={false}
    />
  );
  expect(
    screen.getByRole('button', { name: 'foundation.bank.manage' }).hasAttribute('disabled')
  ).toBe(true);
  page.rerender(
    <PrimaryBankAccountCard
      bankAccount={account}
      onManageClick={manage}
      onAddClick={add}
      hasPermission
    />
  );
  expect(screen.getByText('****0017')).toBeTruthy();
  expect(screen.getByText('North')).toBeTruthy();
  expect(screen.getByText('CURRENT')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'foundation.bank.manage' }));
  expect(manage).toHaveBeenCalledOnce();
  page.rerender(
    <PrimaryBankAccountCard
      bankAccount={null}
      onManageClick={manage}
      onAddClick={add}
      hasPermission
    />
  );
  const buttons = within(page.container).getAllByRole('button');
  fireEvent.click(buttons[buttons.length - 1]);
  expect(add).toHaveBeenCalledOnce();
});
