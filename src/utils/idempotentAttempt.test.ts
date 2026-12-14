import { describe, expect, it, vi } from 'vitest';
import { createIdempotentAttempt } from './idempotentAttempt';

describe('mutation retry intent', () => {
  it('coalesces rapid submits and retains the key after response loss', () => {
    const attempt = createIdempotentAttempt();
    const first = attempt.begin({ supplier: '4', amount: 100 });
    expect(attempt.begin({ supplier: '4', amount: 100 })).toBeNull();
    attempt.finish(false);
    const retry = attempt.begin({ supplier: '4', amount: 100 });
    expect(retry?.idempotency_key).toBe(first?.idempotency_key);
    attempt.finish(true);
    expect(attempt.begin({ supplier: '4', amount: 100 })?.idempotency_key).not.toBe(
      first?.idempotency_key
    );
  });

  it('does not reuse an old key for a newly edited intent', () => {
    const attempt = createIdempotentAttempt();
    const first = attempt.begin({ amount: 100 });
    attempt.finish(false);
    expect(attempt.begin({ amount: 50 })?.idempotency_key).not.toBe(first?.idempotency_key);
  });
});

it.each([undefined, 'FETCH_ERROR', 408, 409, 429, 500])(
  'keeps an uncertain request immutable after status %s until acknowledged',
  (status) => {
    const attempt = createIdempotentAttempt();
    const original = { amount: 40 };
    const first = attempt.begin(original);
    attempt.preserveUncertainPayment({ status });
    attempt.finish(false);
    const changed = vi.fn();
    expect(attempt.begin({ amount: 15 }, changed)).toBeNull();
    expect(changed).toHaveBeenCalledOnce();
    expect(attempt.begin(original)).toEqual(first);
    attempt.preserveUncertainPayment({ status: 422 });
    attempt.finish(false);
    expect(attempt.begin({ amount: 15 })).toBeNull();
    expect(attempt.begin(original)).toEqual(first);
    attempt.finish(true);
    expect(attempt.begin({ amount: 15 })?.idempotency_key).not.toBe(first?.idempotency_key);
  }
);

it('permits an amended collection after the API rejects the original fields', () => {
  const attempt = createIdempotentAttempt();
  const first = attempt.begin({ amount: 100 });
  attempt.preserveUncertainPayment({ status: 422 });
  attempt.finish(false);
  expect(attempt.begin({ amount: 90 })?.idempotency_key).not.toBe(first?.idempotency_key);
});
