import React, { type PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ExpiryAlertsPage from './ExpiryAlertsPage';

const state = vi.hoisted(() => ({
  push: vi.fn(),
  refetch: vi.fn(),
  adjust: vi.fn(),
  queryOverride: vi.fn(),
  complete: vi.fn(),
}));

vi.mock('react-router-dom', () => ({ useHistory: () => ({ push: state.push }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));
vi.mock('@components/Navbar', () => ({ Navbar: () => null }));
vi.mock('@core/auth/authSlice', () => ({
  selectCurrentUser: 'current-user-selector',
  selectCommercialAccess: 'commercial-selector',
}));
vi.mock('@core/hooks', () => ({
  useAppSelector: (selector: string) =>
    selector === 'current-user-selector' ? { roles: ['OWNER'] } : { status: 'ACTIVE' },
}));
vi.mock('@core/commercial/commercialAccess', () => ({
  canUseCommercialFeature: () => true,
}));
vi.mock('@core/permissions/permissions', () => ({ hasPermission: () => true }));
vi.mock('@core/services/notificationService', () => ({
  apiErrorMessage: () => 'expiry.adjustFailed',
}));
vi.mock('@core/api/expiryApi', () => ({
  useAdjustExpiryBatchMutation: () => [state.adjust, { isLoading: false }],
  useGetExpiryAlertsQuery: (args: unknown) =>
    state.queryOverride(args) ?? {
      data: {
        data: {
          summary: {
            expiredBatches: 1,
            nearExpiryBatches: 1,
            affectedUnits: 9,
            affectedValue: 540,
            valuationEstimated: true,
          },
          batches: [
            {
              id: 'batch-1',
              productId: '42',
              productName: 'Groundnut oil',
              sku: 'OIL-1',
              batchNumber: 'LOT-9',
              expiryDate: '2026-11-20',
              quantity: 6,
              daysToExpiry: 16,
              state: 'NEAR_EXPIRY',
            },
            {
              id: 'batch-2',
              productId: '43',
              productName: 'Milk powder',
              sku: 'MILK-1',
              batchNumber: 'LOT-2',
              expiryDate: '2026-10-30',
              quantity: 3,
              daysToExpiry: -5,
              state: 'EXPIRED',
            },
          ],
        },
      },
      isLoading: false,
      isFetching: false,
      isError: false,
      refetch: state.refetch,
    },
}));
vi.mock('@ionic/react', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: Container,
    IonContent: Container,
    IonRefresher: ({ onIonRefresh }: { onIonRefresh: (e: unknown) => void }) => (
      <button onClick={() => onIonRefresh({ detail: { complete: state.complete } })}>
        Refresh batches
      </button>
    ),
    IonRefresherContent: Container,
    IonBadge: Container,
    IonIcon: Container,
    IonSelect: ({
      children,
      value,
      onChange,
      onIonChange,
      'aria-label': label,
    }: PropsWithChildren<{
      value: string;
      onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void;
      onIonChange?: (e: { detail: { value: string } }) => void;
      'aria-label'?: string;
    }>) => (
      <select
        value={value}
        aria-label={label}
        onChange={(e) => {
          onChange?.(e);
          onIonChange?.({ detail: { value: e.target.value } });
        }}
      >
        {children}
      </select>
    ),
    IonSelectOption: ({ value, children }: PropsWithChildren<{ value: string }>) => (
      <option value={value}>{children}</option>
    ),
    IonModal: ({ children, isOpen }: PropsWithChildren<{ isOpen?: boolean }>) =>
      isOpen ? <div role="dialog">{children}</div> : null,
    IonButton: ({ children, onClick }: PropsWithChildren<{ onClick?: () => void }>) => (
      <button onClick={onClick}>{children}</button>
    ),
  };
});

afterEach(() => {
  cleanup();
  state.push.mockClear();
  state.refetch.mockReset();
  state.adjust.mockReset();
  state.queryOverride.mockReset();
  state.complete.mockClear();
});

it('requires an explicit reason and confirmation before writing off a batch', async () => {
  state.adjust.mockReturnValue({ unwrap: () => Promise.resolve({ data: { batchId: 'batch-2' } }) });
  state.refetch.mockResolvedValue(undefined);
  render(<ExpiryAlertsPage />);

  fireEvent.click(screen.getAllByRole('button', { name: 'expiry.writeOff' })[0]);
  expect(screen.getByRole('dialog')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('expiry.adjustQuantity'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('expiry.adjustReason'), {
    target: { value: 'Expired stock removed from shelf' },
  });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'expiry.confirmWriteOff' }));

  expect(state.adjust).toHaveBeenCalledWith(
    expect.objectContaining({
      batchId: 'batch-2',
      quantity: 2,
      disposition: 'EXPIRED',
      reason: 'Expired stock removed from shelf',
      idempotencyKey: expect.stringMatching(/^.{8,}$/),
    })
  );
});

describe.each([
  ['mobile', 390],
  ['tablet', 768],
  ['web', 1440],
])('ExpiryAlertsPage on %s', (_device, width) => {
  it('keeps the summary, batch state and product action available', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
    render(<ExpiryAlertsPage />);

    expect(screen.getByText('expiry.expired')).toBeTruthy();
    expect(screen.getByText('expiry.nearExpiry')).toBeTruthy();
    expect(screen.getByText('expiry.stockAtRiskEstimated')).toBeTruthy();
    expect(screen.getByText('expiry.valuationEstimatedHint')).toBeTruthy();
    expect(screen.getByText('Groundnut oil')).toBeTruthy();
    const groundnutRow = screen.getByText('Groundnut oil').closest('article');
    expect(groundnutRow).toBeTruthy();
    fireEvent.click(within(groundnutRow!).getByRole('button', { name: 'expiry.reviewProduct' }));
    expect(state.push).toHaveBeenCalledWith('/products/42');
  });
});

vi.mock('@components/SelectionControl', async () => {
  const ionic = await import('@ionic/react');
  return { SelectionControl: ionic.IonSelect, SelectionOption: ionic.IonSelectOption };
});
it('requires a whole quantity within batch stock and replays an uncertain write-off using the same key', async () => {
  state.adjust
    .mockReturnValueOnce({ unwrap: () => Promise.reject({ status: 503 }) })
    .mockReturnValue({ unwrap: () => Promise.resolve({}) });
  render(<ExpiryAlertsPage />);
  fireEvent.click(screen.getByRole('button', { name: /expiry.expired/ }));
  expect(screen.queryByText('Groundnut oil')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'expiry.writeOff' }));
  const save = screen.getByRole('button', { name: 'expiry.confirmWriteOff' });
  const change = (name: string, value: string) =>
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  change('expiry.adjustQuantity', '4');
  change('expiry.adjustReason', ' Damaged packaging ');
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(save);
  expect(screen.getByRole('alert').textContent).toBe('expiry.adjustValidation');
  expect(state.adjust).not.toHaveBeenCalled();
  change('expiry.adjustQuantity', '1');
  change('expiry.disposition', 'DAMAGED');
  fireEvent.click(save);
  expect(await screen.findByText('expiry.adjustFailed')).toBeTruthy();
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(state.adjust.mock.calls[1]).toEqual(state.adjust.mock.calls[0]);
  expect(state.adjust.mock.calls[0][0]).toMatchObject({
    quantity: 1,
    batchId: 'batch-2',
    disposition: 'DAMAGED',
    reason: 'Damaged packaging',
  });
  fireEvent.click(screen.getByRole('button', { name: /expiry.expired/ }));
  fireEvent.click(screen.getByRole('button', { name: /expiry.nearExpiry/ }));
  expect(screen.getByText('Groundnut oil')).toBeTruthy();
  expect(screen.queryByText('Milk powder')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'expiry.writeOff' }));
  fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});
it('reloads a failed alert query and requests the selected expiry window', async () => {
  state.queryOverride.mockReturnValue({ isLoading: true, refetch: state.refetch });
  const view = render(<ExpiryAlertsPage />);
  expect(screen.getByRole('status').textContent).toContain('common.loading');
  state.queryOverride.mockReturnValue({ isError: true, refetch: state.refetch });
  view.rerender(<ExpiryAlertsPage />);
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
  expect(state.refetch).toHaveBeenCalledOnce();
  state.queryOverride.mockReset();
  view.rerender(<ExpiryAlertsPage />);
  fireEvent.change(screen.getByLabelText('expiry.windowLabel'), { target: { value: '60' } });
  expect(state.queryOverride).toHaveBeenLastCalledWith({ windowDays: 60 });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh batches' }));
  await waitFor(() => expect(state.complete).toHaveBeenCalledOnce());
});
