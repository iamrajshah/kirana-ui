import React, { type PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ShiftsPage from './ShiftsPage';

const mocks = vi.hoisted(() => ({
  currentQuery: vi.fn(),
  historyQuery: vi.fn(),
  openShift: vi.fn(),
  adjustShift: vi.fn(),
  closeShift: vi.fn(),
  openUnwrap: vi.fn(),
  adjustUnwrap: vi.fn(),
  closeUnwrap: vi.fn(),
  refetchCurrent: vi.fn(),
  refetchHistory: vi.fn(),
}));

vi.mock('@core/commercial/useDeviceWriteAccess', () => ({ useDeviceWriteAccess: () => true }));
vi.mock('@core/api/shiftApi', () => ({
  useGetCurrentShiftQuery: () => mocks.currentQuery(),
  useGetShiftsQuery: () => mocks.historyQuery(),
  useOpenShiftMutation: () => [mocks.openShift, { isLoading: false }],
  useAddShiftAdjustmentMutation: () => [mocks.adjustShift, { isLoading: false }],
  useCloseShiftMutation: () => [mocks.closeShift, { isLoading: false }],
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@components', async () => ({
  Input: ({
    label,
    value,
    onChange,
  }: {
    label: string;
    value: string;
    onChange: (value: string) => void;
  }) => (
    <label>
      {label}
      <input aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  ),
  Select: (await import('@components/Select')).Select,
}));

vi.mock('@ionic/react', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  const Button = ({
    children,
    disabled,
    onClick,
  }: PropsWithChildren & React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
  return {
    IonBadge: Container,
    IonButton: Button,
    IonCard: Container,
    IonCardContent: Container,
    IonCardHeader: Container,
    IonCardTitle: Container,
    IonContent: Container,
    IonHeader: Container,
    IonPage: Container,
    IonSpinner: () => null,
    IonTitle: Container,
    IonToolbar: Container,
  };
});

const activeShift = {
  id: '12',
  status: 'OPEN',
  opening_cash: '1000.00',
  cash_sales: '0.00',
  cash_in: '0.00',
  cash_out: '0.00',
  expected_cash: '1000.00',
  opened_at: '2026-10-30T00:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.refetchCurrent.mockResolvedValue(undefined);
  mocks.refetchHistory.mockResolvedValue(undefined);
  mocks.openUnwrap.mockResolvedValue(undefined);
  mocks.adjustUnwrap.mockResolvedValue(undefined);
  mocks.closeUnwrap.mockResolvedValue(undefined);
  mocks.openShift.mockReturnValue({ unwrap: mocks.openUnwrap });
  mocks.adjustShift.mockReturnValue({ unwrap: mocks.adjustUnwrap });
  mocks.closeShift.mockReturnValue({ unwrap: mocks.closeUnwrap });
  mocks.historyQuery.mockReturnValue({
    data: { data: [] },
    isLoading: false,
    refetch: mocks.refetchHistory,
  });
});

afterEach(cleanup);

describe('ShiftsPage amount validation', () => {
  it('never opens a shift with a non-finite or negative amount', async () => {
    mocks.currentQuery.mockReturnValue({
      data: { data: null },
      isLoading: false,
      refetch: mocks.refetchCurrent,
    });
    render(<ShiftsPage />);

    const openingCash = screen.getByLabelText('shifts.openingCash');
    const submit = screen.getByRole('button', { name: 'shifts.openShift' });
    for (const invalid of ['NaN', 'Infinity', '-1']) {
      fireEvent.change(openingCash, { target: { value: invalid } });
      expect(submit).toHaveProperty('disabled', true);
      fireEvent.click(submit);
    }
    expect(mocks.openShift).not.toHaveBeenCalled();

    fireEvent.change(openingCash, { target: { value: '0' } });
    expect(submit).toHaveProperty('disabled', false);
    fireEvent.click(submit);
    await waitFor(() => expect(mocks.openShift).toHaveBeenCalledWith({ opening_cash: 0 }));
  });

  it('never adjusts or closes a shift with an invalid amount', async () => {
    mocks.currentQuery.mockReturnValue({
      data: { data: activeShift },
      isLoading: false,
      refetch: mocks.refetchCurrent,
    });
    render(<ShiftsPage />);

    const adjustmentAmount = screen.getByLabelText('common.amount');
    const adjustmentNote = screen.getByLabelText('shifts.reason');
    const saveMovement = screen.getByRole('button', { name: 'shifts.saveMovement' });
    fireEvent.change(adjustmentNote, { target: { value: 'Petty cash' } });
    for (const invalid of ['NaN', 'Infinity', '-1', '0']) {
      fireEvent.change(adjustmentAmount, { target: { value: invalid } });
      expect(saveMovement).toHaveProperty('disabled', true);
      fireEvent.click(saveMovement);
    }
    expect(mocks.adjustShift).not.toHaveBeenCalled();

    fireEvent.change(adjustmentAmount, { target: { value: '50' } });
    fireEvent.click(saveMovement);
    await waitFor(() =>
      expect(mocks.adjustShift).toHaveBeenCalledWith({
        id: '12',
        type: 'CASH_OUT',
        amount: 50,
        note: 'Petty cash',
      })
    );

    const countedCash = screen.getByLabelText('shifts.countedCash');
    const closeShift = screen.getByRole('button', { name: 'shifts.closeShift' });
    for (const invalid of ['NaN', 'Infinity', '-1']) {
      fireEvent.change(countedCash, { target: { value: invalid } });
      expect(closeShift).toHaveProperty('disabled', true);
      fireEvent.click(closeShift);
    }
    expect(mocks.closeShift).not.toHaveBeenCalled();

    fireEvent.change(countedCash, { target: { value: '1000' } });
    fireEvent.click(closeShift);
    await waitFor(() =>
      expect(mocks.closeShift).toHaveBeenCalledWith({ id: '12', counted_cash: 1000 })
    );
  });
});

it('requires a variance note for a short drawer and retains the count if closing fails', async () => {
  mocks.currentQuery.mockReturnValue({
    data: { data: activeShift },
    refetch: mocks.refetchCurrent,
  });
  mocks.closeUnwrap.mockRejectedValueOnce({ data: { message: 'Drawer changed' } });
  render(<ShiftsPage />);
  const cash = screen.getByLabelText('shifts.countedCash');
  fireEvent.change(cash, { target: { value: '985.25' } });
  const close = screen.getByRole('button', { name: 'shifts.closeShift' });
  expect(close).toHaveProperty('disabled', true);
  fireEvent.change(screen.getByLabelText('shifts.closingNoteRequired'), {
    target: { value: 'Cash recounted at counter' },
  });
  fireEvent.click(close);
  await waitFor(() =>
    expect(mocks.closeShift).toHaveBeenCalledWith({
      id: '12',
      counted_cash: 985.25,
      closing_note: 'Cash recounted at counter',
    })
  );
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Drawer changed');
  expect(cash).toHaveProperty('value', '985.25');
  expect(mocks.refetchCurrent).not.toHaveBeenCalled();
});

it('keeps a refused drawer movement for correction, then records cash received and refreshes totals', async () => {
  mocks.currentQuery.mockReturnValue({
    data: { data: activeShift },
    refetch: mocks.refetchCurrent,
  });
  mocks.adjustUnwrap
    .mockRejectedValueOnce({
      data: { message: 'Cash removed cannot exceed the expected drawer cash' },
    })
    .mockResolvedValueOnce({});
  render(<ShiftsPage />);
  const value = screen.getByLabelText('common.amount');
  const reason = screen.getByLabelText('shifts.reason');
  fireEvent.change(value, { target: { value: '1050' } });
  fireEvent.change(reason, { target: { value: '  Till transfer  ' } });
  const save = screen.getByRole('button', { name: 'shifts.saveMovement' });
  fireEvent.click(save);
  expect(await screen.findByRole('alert')).toHaveProperty(
    'textContent',
    'Cash removed cannot exceed the expected drawer cash'
  );
  expect(value).toHaveProperty('value', '1050');
  expect(reason).toHaveProperty('value', '  Till transfer  ');
  expect(mocks.refetchCurrent).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('combobox', { name: 'shifts.movementType' }));
  fireEvent.click(screen.getByRole('button', { name: 'shifts.cashIn' }));
  fireEvent.change(value, { target: { value: '10.50' } });
  fireEvent.click(save);
  await waitFor(() => expect(mocks.refetchHistory).toHaveBeenCalledOnce());
  expect(mocks.refetchCurrent).toHaveBeenCalledOnce();
  expect(mocks.adjustShift).toHaveBeenLastCalledWith({
    id: '12',
    type: 'CASH_IN',
    amount: 10.5,
    note: 'Till transfer',
  });
  expect(mocks.closeShift).not.toHaveBeenCalled();
});

it('labels open and closed historical shifts even when an older record has no cashier or expected count', () => {
  mocks.currentQuery.mockReturnValue({ data: { data: null }, refetch: mocks.refetchCurrent });
  mocks.historyQuery.mockReturnValue({
    data: {
      data: [
        {
          ...activeShift,
          id: '1',
          user_name: 'Nisha',
          counter_label: 'Front counter',
          variance: null,
        },
        {
          ...activeShift,
          id: '2',
          user_name: null,
          status: 'CLOSED',
          counter_label: null,
          expected_cash: null,
          variance: '-2.50',
        },
      ],
    },
    refetch: mocks.refetchHistory,
  });
  render(<ShiftsPage />);
  const history = screen.getByRole('heading', { name: 'shifts.recent' }).closest('section')!;
  const rows = within(history).getAllByRole('article');
  expect(rows).toHaveLength(2);
  expect(rows[0].textContent).toContain('Nisha');
  expect(rows[0].textContent).toContain('Front counter');
  expect(rows[0].textContent).not.toContain('shifts.variance');
  expect(rows[1].textContent).toContain('common.defaultUserRole');
  expect(rows[1].textContent).toContain('—');
  expect(rows[1].textContent).toContain('shifts.variance');
});
