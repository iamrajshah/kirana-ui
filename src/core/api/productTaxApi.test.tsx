import { configureStore } from '@reduxjs/toolkit';
import { act, renderHook, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { type PropsWithChildren } from 'react';
import { expect, it, vi } from 'vitest';
import { apiSlice } from './apiSlice';
import {
  useApplyProductTaxMutation,
  useGetProductTaxQuery,
  usePreviewProductTaxMutation,
} from './productTaxApi';

it('refetches the reviewed product page only after a successful tax update', async () => {
  const store = configureStore({
    reducer: { [apiSlice.reducerPath]: apiSlice.reducer },
    middleware: (defaults) => defaults().concat(apiSlice.middleware),
  });
  const calls: { path: string; method: string; body: unknown }[] = [];
  let accept = false;
  const NativeRequest = Request;
  vi.stubGlobal(
    'Request',
    class extends NativeRequest {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        super(input, init ? { ...init, signal: undefined } : init);
      }
    }
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (req: Request) => {
      const url = new URL(req.url);
      calls.push({
        path: url.pathname + url.search,
        method: req.method,
        body: req.method === 'POST' ? await req.json() : null,
      });
      if (req.method === 'GET') return Response.json({ data: { total: 0, rows: [] } });
      if (url.pathname.endsWith('/apply') && !accept)
        return Response.json({ message: 'review has changed' }, { status: 409 });
      return Response.json({ data: { changedCount: 1, changes: [] } });
    })
  );
  const hooks = renderHook(
    () => ({
      list: useGetProductTaxQuery({ skip: 0, take: 10, search: 'Tea', incomplete: true }),
      preview: usePreviewProductTaxMutation()[0],
      apply: useApplyProductTaxMutation()[0],
    }),
    { wrapper: ({ children }: PropsWithChildren) => <Provider store={store}>{children}</Provider> }
  );
  const expected = {
    hsnCode: null,
    gstPercent: null,
    uqcCode: null,
    unitLabel: null,
    uqcQuantityFactor: null,
  };
  const input = {
    rows: [{ variantId: '7', expected, values: { ...expected, hsnCode: '0902', gstPercent: 5 } }],
  };
  try {
    await waitFor(() => expect(hooks.result.current.list.isSuccess).toBe(true));
    const first = calls[0];
    const url = new URL(first.path, 'https://example.test');
    expect(url.pathname).toMatch(/\/products\/tax-review$/);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      skip: '0',
      take: '10',
      search: 'Tea',
      incomplete: 'true',
    });
    await act(async () => {
      await hooks.result.current.preview(input).unwrap();
    });
    expect(calls.at(-1)).toMatchObject({
      path: expect.stringMatching(/\/preview$/),
      method: 'POST',
      body: input,
    });
    await act(async () => {
      await expect(hooks.result.current.apply(input).unwrap()).rejects.toMatchObject({
        status: 409,
      });
    });
    expect(calls.filter((x) => x.method === 'GET')).toHaveLength(1);
    accept = true;
    await act(async () => {
      await hooks.result.current.apply(input).unwrap();
    });
    await waitFor(() => expect(calls.filter((x) => x.method === 'GET')).toHaveLength(2));
    expect(calls.at(-1)).toEqual(first);
  } finally {
    hooks.unmount();
    store.dispatch(apiSlice.util.resetApiState());
    vi.unstubAllGlobals();
  }
});
