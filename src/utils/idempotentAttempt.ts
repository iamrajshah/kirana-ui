import { generateIdempotencyKey } from './helpers';

/** Keep the same intent key after an uncertain response; coalesce rapid submits. */
export const createIdempotentAttempt = () => {
  let pending = false;
  let mustReplay = false;
  let current: { intent: string; key: string } | null = null;
  return {
    begin<T extends object>(
      payload: T,
      onChangedUncertainIntent?: () => void
    ): (T & { idempotency_key: string }) | null {
      if (pending) return null;
      const intent = JSON.stringify(payload);
      if (mustReplay && current?.intent !== intent) {
        onChangedUncertainIntent?.();
        return null;
      }
      if (!current || current.intent !== intent) {
        current = { intent, key: generateIdempotencyKey() };
      }
      pending = true;
      return { ...payload, idempotency_key: current.key };
    },
    preserveUncertainPayment(error: unknown): void {
      const status =
        typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined;
      // A timed-out request or a server conflict may already have posted. Only
      // an acknowledged replay clears a previously uncertain financial intent.
      if (typeof status !== 'number' || ![400, 401, 403, 404, 422].includes(status))
        mustReplay = true;
    },
    acknowledge(key: string): void {
      if (current?.key === key && !pending) {
        current = null;
        mustReplay = false;
      }
    },
    finish(succeeded: boolean): void {
      pending = false;
      if (succeeded) {
        current = null;
        mustReplay = false;
      }
    },
  };
};
