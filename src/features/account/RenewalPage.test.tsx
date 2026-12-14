// @vitest-environment jsdom
import React, { type PropsWithChildren, type SelectHTMLAttributes } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RenewalPage } from './RenewalPage';
import type { RenewalRequest } from '@core/api/subscriptionApi';
const api = vi.hoisted(() => ({
  list: { data: [] as RenewalRequest[], isLoading: false, isError: false, refetch: vi.fn() },
  create: vi.fn(),
  upload: vi.fn(),
  mutation: { isError: false, isLoading: false, error: undefined },
  proof: {
    isLoading: false,
    isError: false,
    originalArgs: undefined as undefined | { requestId: string },
  },
}));
vi.mock('@ionic/react', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return { IonPage: Box, IonContent: Box };
});
vi.mock('@components/SelectionControl', () => ({
  SelectionControl: (props: SelectHTMLAttributes<HTMLSelectElement>) => <select {...props} />,
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@core/api/lifecycleApi', () => ({
  useGetPublicProductQuery: () => ({
    data: {
      plans: [
        { code: 'PRO', name: 'Professional' },
        { code: 'DEMO', name: 'Demo' },
        { code: 'STARTER', name: 'Starter' },
      ],
    },
  }),
}));
vi.mock('@core/api/subscriptionApi', () => ({
  useListRenewalsQuery: () => api.list,
  useSubmitRenewalMutation: () => [
    (args: unknown) => ({ unwrap: () => api.create(args) }),
    api.mutation,
  ],
  useUploadRenewalProofMutation: () => [
    (args: unknown) => ({ unwrap: () => api.upload(args) }),
    api.proof,
  ],
}));
const request: RenewalRequest = {
  id: 'rq-1',
  status: 'PENDING',
  billingCycle: 'YEARLY',
  provider: 'UPI',
  transactionReference: 'TXN-347',
  amountPaise: 4099,
  currency: 'INR',
  plan: { name: 'Professional', code: 'PRO', version: 1 },
  createdAt: '2026-12-10',
  decidedAt: null,
  decisionReason: null,
  proof: null,
};
const proof = new File(['sample'], 'transfer.png', { type: 'image/png' });
function view() {
  return render(
    <MemoryRouter>
      <RenewalPage />
    </MemoryRouter>
  );
}
function setAmount(value: string) {
  fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value } });
}
function selectProof(file?: File) {
  fireEvent.change(screen.getByLabelText(/renewal.proof/), {
    target: { files: file ? [file] : [] },
  });
}
function submit() {
  fireEvent.submit(screen.getByRole('button', { name: 'renewal.submit' }).closest('form')!);
}
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(api.list, { isLoading: false, isError: false, data: [] });
  Object.assign(api.mutation, { isError: false, isLoading: false });
  Object.assign(api.proof, { isLoading: false, isError: false, originalArgs: undefined });
  api.create.mockResolvedValue(request);
  api.upload.mockResolvedValue({});
});
afterEach(cleanup);
it('submits the chosen plan, collection reference and exact paise, then attaches the selected proof to that request', async () => {
  view();
  expect(screen.queryByRole('option', { name: 'Demo' })).toBeNull();
  fireEvent.change(screen.getByLabelText('renewal.plan'), { target: { value: 'STARTER' } });
  fireEvent.change(screen.getByLabelText('renewal.billingCycle'), {
    target: { value: 'QUARTERLY' },
  });
  fireEvent.change(screen.getByLabelText('renewal.provider'), { target: { value: 'UPI' } });
  fireEvent.change(screen.getByLabelText('renewal.reference'), { target: { value: 'TXN-347' } });
  setAmount('40.99');
  selectProof(proof);
  submit();
  expect(await screen.findByText('renewal.submitted')).toBeTruthy();
  expect(api.create).toHaveBeenCalledWith({
    planCode: 'STARTER',
    billingCycle: 'QUARTERLY',
    provider: 'UPI',
    transactionReference: 'TXN-347',
    amountPaise: 4099,
  });
  expect(api.upload).toHaveBeenCalledWith({ requestId: 'rq-1', file: proof });
  expect((screen.getByPlaceholderText('0.00') as HTMLInputElement).value).toBe('');
});
it('rejects zero or invalid proof before creating a request', () => {
  view();
  setAmount('0');
  submit();
  expect(screen.getByRole('alert').textContent).toBe('renewal.amountInvalid');
  setAmount('100');
  selectProof(new File(['text'], 'record.txt', { type: 'text/plain' }));
  submit();
  expect(screen.getByRole('alert').textContent).toBe('renewal.proofInvalid');
  const huge = new File(['data'], 'scan.jpg', { type: 'image/jpeg' });
  Object.defineProperty(huge, 'size', { value: 5 * 1024 * 1024 + 1 });
  selectProof(huge);
  submit();
  expect(api.create).not.toHaveBeenCalled();
});
it('retains an uncertain proof against the existing renewal and retries without creating another request', async () => {
  const r = view();
  api.upload.mockRejectedValueOnce(new Error('network'));
  setAmount('100');
  selectProof(proof);
  submit();
  await waitFor(() => expect(api.upload).toHaveBeenCalledTimes(1));
  api.list.data = [request];
  Object.assign(api.proof, { isError: true, originalArgs: { requestId: request.id } });
  r.rerender(
    <MemoryRouter>
      <RenewalPage />
    </MemoryRouter>
  );
  expect(screen.getByRole('alert').textContent).toBe('renewal.proofUploadFailed');
  expect(screen.queryByRole('button', { name: 'renewal.submit' })).toBeNull();
  const send = screen.getByRole('button', { name: 'renewal.sendProof' }) as HTMLButtonElement;
  expect(send.disabled).toBe(true);
  selectProof(proof);
  fireEvent.click(send);
  expect(await screen.findByText('renewal.proofReceived')).toBeTruthy();
  expect(api.upload).toHaveBeenLastCalledWith({ requestId: 'rq-1', file: proof });
  expect(api.create).toHaveBeenCalledTimes(1);
});
it('validates an attachment after reopening a pending request and retains the selection when retrying an upload error', async () => {
  api.list.data = [request];
  view();
  selectProof(new File(['text'], 'invalid.csv', { type: 'text/csv' }));
  const send = screen.getByRole('button', { name: 'renewal.sendProof' });
  fireEvent.click(send);
  expect(screen.getByText('renewal.proofInvalid')).toBeTruthy();
  expect(api.upload).not.toHaveBeenCalled();
  selectProof(proof);
  api.upload.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(send);
  expect(await screen.findByText('renewal.proofUploadFailed')).toBeTruthy();
  fireEvent.click(send);
  expect(await screen.findByText('renewal.proofReceived')).toBeTruthy();
  expect(api.create).not.toHaveBeenCalled();
});
it.each([
  ['PENDING_UPLOAD', 'renewal.proofProcessing'],
  ['FINALIZED', 'renewal.proofReceived'],
])('represents existing %s proof without offering a duplicate upload', (status, label) => {
  api.list.data = [{ ...request, proof: { id: 'p', status, mimeType: 'image/png', byteSize: 5 } }];
  view();
  expect(screen.getByText(label)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'renewal.sendProof' })).toBeNull();
});
it('distinguishes a failed or empty renewal history from pending, declined and loading records', () => {
  api.list.isLoading = true;
  const r = view();
  const refresh = () =>
    r.rerender(
      <MemoryRouter>
        <RenewalPage />
      </MemoryRouter>
    );
  expect(screen.getByText('common.loading')).toBeTruthy();
  Object.assign(api.list, { isLoading: false, isError: true });
  refresh();
  expect(screen.getByRole('alert').textContent).toBe('renewal.loadFailed');
  fireEvent.click(screen.getByText('common.refresh'));
  expect(api.list.refetch).toHaveBeenCalledOnce();
  api.list.isError = false;
  refresh();
  expect(screen.getByText('renewal.empty')).toBeTruthy();
  api.list.data = [{ ...request, status: 'REJECTED', decisionReason: 'Reference missing' }];
  refresh();
  expect(screen.getByText('renewal.status.REJECTED')).toBeTruthy();
  expect(screen.getByText('renewal.reason')).toBeTruthy();
});
