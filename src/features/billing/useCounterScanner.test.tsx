import { act, cleanup, createEvent, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useCounterScanner } from './useCounterScanner';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});
let clock = 1000;
const keydown = (target: Document | HTMLElement, key: string) => {
  const event = createEvent.keyDown(target, { key });
  Object.defineProperty(event, 'timeStamp', { value: clock++ });
  fireEvent(target, event);
};
const scan = (code: string, suffix = 'Enter', target: Document | HTMLElement = document) => {
  for (const key of code) keydown(target, key);
  keydown(target, suffix);
};

describe('counter HID capture', () => {
  it('accepts 100 scans including intentional repeated codes without clicking', () => {
    const callback = vi.fn();
    renderHook(() => useCounterScanner(true, callback));
    act(() => {
      for (let i = 0; i < 100; i++) scan('8901234567890');
    });
    expect(callback).toHaveBeenCalledTimes(100);
    expect(callback).toHaveBeenLastCalledWith('8901234567890');
  });
  it('accepts a Tab suffix but keeps ordinary Tab navigation', () => {
    const callback = vi.fn();
    renderHook(() => useCounterScanner(true, callback));
    scan('ABC123', 'Tab');
    expect(callback).toHaveBeenCalledWith('ABC123');
    expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(true);
  });
  it('ignores slow typing and discards an incomplete burst', () => {
    const callback = vi.fn();
    renderHook(() => useCounterScanner(true, callback));
    for (const key of '123456') {
      keydown(document, key);
      clock += 150;
    }
    keydown(document, 'Enter');
    expect(callback).not.toHaveBeenCalled();
    scan('NEW123');
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith('NEW123');
  });
  it('does not read quantity, customer or payment input, including shadow inputs', () => {
    const callback = vi.fn();
    renderHook(() => useCounterScanner(true, callback));
    const host = document.createElement('div');
    document.body.append(host);
    const input = document.createElement('input');
    host.attachShadow({ mode: 'open' }).append(input);
    scan('8901234567890', 'Enter', input);
    expect(callback).not.toHaveBeenCalled();
  });
  it('ignores retained hidden Ionic overlays but pauses when they become visible', () => {
    const callback = vi.fn();
    renderHook(() => useCounterScanner(true, callback));
    const wrapper = document.createElement('ion-loading');
    wrapper.className = 'overlay-hidden';
    wrapper.innerHTML = '<div role="dialog" aria-modal="true"></div>';
    document.body.append(wrapper);
    scan('8901234567890');
    wrapper.classList.remove('overlay-hidden');
    wrapper.style.display = 'none';
    scan('8901234567890');
    wrapper.style.display = '';
    scan('8901234567890');
    expect(callback).toHaveBeenCalledTimes(2);
    wrapper.hidden = true;
    scan('8901234567890');
    expect(callback).toHaveBeenCalledTimes(3);
  });
  it('pauses for modal dialogs and discards a partial code when disabled', () => {
    const callback = vi.fn();
    const { rerender, unmount } = renderHook(
      ({ enabled }) => useCounterScanner(enabled, callback),
      { initialProps: { enabled: true } }
    );
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.append(modal);
    scan('8901234567890');
    modal.remove();
    expect(callback).not.toHaveBeenCalled();
    scan('123', 'Shift');
    rerender({ enabled: false });
    scan('8901234567890');
    rerender({ enabled: true });
    keydown(document, 'Enter');
    expect(callback).not.toHaveBeenCalled();
    scan('8901234567890');
    expect(callback).toHaveBeenCalledTimes(1);
    unmount();
    scan('8901234567890');
    expect(callback).toHaveBeenCalledTimes(1);
  });
});

it('suspends barcode capture while a searchable selection menu is open', () => {
  const callback = vi.fn();
  renderHook(() => useCounterScanner(true, callback));
  const popup = document.createElement('div');
  popup.dataset.selectionPopup = 'true';
  document.body.append(popup);
  scan('8901234567890');
  expect(callback).not.toHaveBeenCalled();
  popup.remove();
  scan('8901234567890');
  expect(callback).toHaveBeenCalledOnce();
});

it('does not commit a scan if a picker opens halfway through its burst', () => {
  const callback = vi.fn();
  renderHook(() => useCounterScanner(true, callback));
  for (const key of '890123') keydown(document, key);
  const popup = document.createElement('div');
  popup.dataset.selectionPopup = 'true';
  document.body.append(popup);
  for (const key of '4567890') keydown(document, key);
  keydown(document, 'Enter');
  expect(callback).not.toHaveBeenCalled();
});

it.each(['Enter', 'Tab'])(
  'rejects the entire paused frame even when its trailing digits match another SKU, then accepts a clean %s-terminated scan',
  (suffix) => {
    const scanned = vi.fn(),
      interrupted = vi.fn();
    renderHook(() => useCounterScanner(true, scanned, interrupted));
    for (const glyph of '8901234') keydown(document, glyph);
    clock += 81;
    scan('567890', suffix);
    expect(scanned).not.toHaveBeenCalled();
    expect(interrupted).toHaveBeenCalledOnce();
    scan('567890', suffix);
    expect(scanned.mock.calls).toEqual([['567890']]);
  }
);
it('rejects a delayed terminator, overflow, or a repeated key without committing any suffix', () => {
  const scanned = vi.fn(),
    interrupted = vi.fn();
  renderHook(() => useCounterScanner(true, scanned, interrupted));
  for (const key of 'TEA20') keydown(document, key);
  clock += 90;
  keydown(document, 'Enter');
  scan('1'.repeat(137));
  for (const key of 'TEA') keydown(document, key);
  fireEvent.keyDown(document, { key: 'A', repeat: true });
  scan('67890');
  expect(scanned).not.toHaveBeenCalled();
  expect(interrupted).toHaveBeenCalledTimes(3);
  scan('1'.repeat(128));
  expect(scanned.mock.calls).toEqual([['1'.repeat(128)]]);
});
it('accepts real Shift-generated uppercase codes and leaves ordinary slow typing and Tab navigation alone', () => {
  const scanned = vi.fn(),
    interrupted = vi.fn();
  renderHook(() => useCounterScanner(true, scanned, interrupted));
  for (const key of ['Shift', 'A', 'Shift', 'B', 'Shift', 'C', '-', '9', 'Enter'])
    keydown(document, key);
  for (const key of 'hello') {
    keydown(document, key);
    clock += 180;
  }
  const tab = createEvent.keyDown(document, { key: 'Tab' });
  Object.defineProperty(tab, 'timeStamp', { value: clock });
  expect(fireEvent(document, tab)).toBe(true);
  expect(scanned.mock.calls).toEqual([['ABC-9']]);
  expect(interrupted).not.toHaveBeenCalled();
});

it.each(['Enter', 'Tab'])(
  'consumes the %s terminator after two interrupted two-character bursts',
  (key) => {
    const scanned = vi.fn();
    const interrupted = vi.fn();
    renderHook(() => useCounterScanner(true, scanned, interrupted));
    keydown(document, '1');
    keydown(document, '2');
    clock += 90;
    keydown(document, '3');
    keydown(document, '4');
    const terminator = createEvent.keyDown(document, { key });
    Object.defineProperty(terminator, 'timeStamp', { value: clock++ });
    expect(fireEvent(document, terminator)).toBe(false);
    expect(interrupted).toHaveBeenCalledOnce();
    expect(scanned).not.toHaveBeenCalled();
    scan('1234', key);
    expect(scanned.mock.calls).toEqual([['1234']]);
  }
);
