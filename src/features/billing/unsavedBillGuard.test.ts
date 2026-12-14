import { afterEach, expect, it, vi } from 'vitest';
import { protectUnsavedBill } from './unsavedBillGuard';

afterEach(() => {
  window.onbeforeunload = null;
});

it('cancels navigation and preserves an existing browser handler during an unsaved bill', () => {
  const existing = vi.fn(() => 'other pending work');
  window.onbeforeunload = existing;
  const release = protectUnsavedBill();
  const unload = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
  expect(window.onbeforeunload?.call(window, unload)).toBe('other pending work');
  expect(unload.defaultPrevented).toBe(true);
  expect(existing).toHaveBeenCalledWith(unload);
  release();
  expect(window.onbeforeunload).toBe(existing);
});

it('returns the legacy prompt signal and leaves a subsequently installed handler alone', () => {
  const release = protectUnsavedBill();
  const unload = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
  expect(window.onbeforeunload?.call(window, unload)).toBe(true);
  const other = () => 'another form';
  window.onbeforeunload = other;
  release();
  expect(window.onbeforeunload).toBe(other);
});
