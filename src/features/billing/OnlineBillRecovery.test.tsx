import { configureStore } from '@reduxjs/toolkit';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { apiSlice } from '@core/api/apiSlice';
import { OnlineBillRecovery } from './OnlineBillRecovery';

vi.mock('@ionic/react', () => ({
  IonContent: ({ children }: React.PropsWithChildren) => children,
}));
vi.mock('../offline/counterTranslations', () => ({ default: { t: (key: string) => key } }));
function pendingResponse() {
  let resolve: (response: Response) => void;
  const promise = new Promise<Response>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}
function openBill() {
  const store = configureStore({
    reducer: { [apiSlice.reducerPath]: apiSlice.reducer },
    middleware: (defaults) => defaults().concat(apiSlice.middleware),
  });
  const transport = vi.fn<(input: Request) => Promise<Response>>();
  vi.stubGlobal('fetch', transport);
  const NativeRequest = Request;
  vi.stubGlobal(
    'Request',
    class extends NativeRequest {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        super(input, { ...init, signal: undefined });
      }
    }
  );
  const workspace = (owner: string) => (
    <Provider store={store}>
      <MemoryRouter>
        <OnlineBillRecovery billKey="a9dc14d4-892d-4eab-8f38-9775729b62df" owner={owner}>
          <button>Start fresh checkout</button>
        </OnlineBillRecovery>
      </MemoryRouter>
    </Provider>
  );
  return { transport, workspace, store };
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it('keeps checkout unavailable until an authenticated response confirms the current operator has no issued invoice', async () => {
  const { transport, workspace, store } = openBill();
  const release = pendingResponse();
  transport
    .mockImplementationOnce(() => release.promise)
    .mockResolvedValueOnce(Response.json({ data: null }));
  render(workspace('shop-a/cashier-a/1'));
  expect(screen.getByRole('status').textContent).toContain('common.loading');
  expect(screen.queryByText('Start fresh checkout')).toBeNull();
  await act(async () => {
    release.resolve(Response.json({}));
  });
  const retry = await screen.findByRole('button', { name: 'common.retry' });
  expect(screen.queryByText('Start fresh checkout')).toBeNull();
  fireEvent.click(retry);
  expect(await screen.findByText('Start fresh checkout')).toBeTruthy();
  expect(transport).toHaveBeenCalledTimes(2);
  expect(new URL(transport.mock.calls[1][0].url).pathname).toMatch(
    /\/invoices\/checkout-outcome\//
  );
  store.dispatch(apiSlice.util.resetApiState());
});
it('recovers the issued invoice in its original session and performs a new lookup when the same URL is opened by another cashier', async () => {
  const { transport, workspace, store } = openBill();
  const next = pendingResponse();
  transport
    .mockResolvedValueOnce(Response.json({ data: '57' }))
    .mockImplementationOnce(() => next.promise);
  const view = render(workspace('shop-a/cashier-a/1'));
  expect(
    (await screen.findByRole('link', { name: 'offlineCounter.openIssued' })).getAttribute('href')
  ).toBe('/invoices/57');
  view.rerender(workspace('shop-b/cashier-b/2'));
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByText('Start fresh checkout')).toBeNull();
  await act(async () => {
    next.resolve(Response.json({ message: 'Unavailable' }, { status: 503 }));
  });
  expect(await screen.findByRole('button', { name: 'common.retry' })).toBeTruthy();
  expect(screen.queryByText('Start fresh checkout')).toBeNull();
  store.dispatch(apiSlice.util.resetApiState());
});
