import React, { useRef, useState } from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useProductBarcodeCapture } from './useProductBarcodeCapture';
function Form({ enabled = true }: Readonly<{ enabled?: boolean }>) {
  const root = useRef<HTMLDivElement>(null);
  const [code, setCode] = useState('');
  useProductBarcodeCapture(enabled, setCode, root);
  return (
    <>
      <div ref={root}>
        <input aria-label="Name" defaultValue="Tea" />
        <output>{code}</output>
      </div>
      <input aria-label="Other form" />
    </>
  );
}

afterEach(cleanup);
function key(input: HTMLElement, key: string, time: number, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
  Object.defineProperty(event, 'timeStamp', { value: time });
  fireEvent(input, event);
  return event;
}
it('captures only a fast scanner burst in the active product form and restores edited text', () => {
  render(<Form />);
  const input = screen.getByLabelText('Name') as HTMLInputElement;
  let time = 100;
  for (const character of '00123456') {
    key(input, character, time);
    input.value += character;
    time += 5;
  }
  const end = key(input, 'Enter', time);
  expect(end.defaultPrevented).toBe(true);
  expect(input.value).toBe('Tea');
  expect(screen.getByRole('status').textContent).toBe('00123456');
});
it('rejects an oversized scan without storing its suffix or changing the focused field', () => {
  render(<Form />);
  const input = screen.getByLabelText('Name') as HTMLInputElement;
  let time = 100;
  for (const character of '1'.repeat(57)) {
    key(input, character, time);
    input.value += character;
    time += 5;
  }
  expect(key(input, 'Enter', time).defaultPrevented).toBe(true);
  expect(input.value).toBe('Tea');
  expect(screen.getByRole('status').textContent).toBe('');
});

it('keeps ordinary typing/Enter and another form untouched', () => {
  render(<Form />);
  const input = screen.getByLabelText('Name');
  let time = 100;
  for (const character of 'TeaLeaf') {
    key(input, character, time);
    time += 100;
  }
  expect(key(input, 'Enter', time).defaultPrevented).toBe(false);
  const outside = screen.getByLabelText('Other form');
  time = 1000;
  for (const character of '00123456') {
    key(outside, character, time);
    time += 5;
  }
  expect(key(outside, 'Enter', time).defaultPrevented).toBe(false);
  expect(screen.getByRole('status').textContent).toBe('');
});

it('restores the Ionic field model when the scanner sends a Tab terminator', () => {
  render(<Form />);
  const input = screen.getByLabelText('Name') as HTMLInputElement;
  const ion = document.createElement('ion-input');
  input.before(ion);
  ion.appendChild(input);
  const update = vi.fn();
  ion.addEventListener('ionInput', update);
  let time = 60;
  for (const digit of '00321') {
    key(input, digit, time);
    input.value += digit;
    time += 4;
  }
  expect(key(input, 'Tab', time).defaultPrevented).toBe(true);
  expect(ion.value).toBe('Tea');
  expect(update.mock.calls[0][0].detail.value).toBe('Tea');
  expect(screen.getByRole('status').textContent).toBe('00321');
});

it('cancels an interrupted burst on window blur, repeated keys and composition', () => {
  render(<Form />);
  const input = screen.getByLabelText('Name');
  const interrupts = [
    () => fireEvent(window, new Event('blur')),
    () => key(input, '1', 117, { repeat: true }),
    () => key(input, '1', 117, { isComposing: true }),
    () => key(input, 'Shift', 117),
  ];
  for (const interrupt of interrupts) {
    Array.from('1234').forEach((digit, index) => key(input, digit, 100 + index * 4));
    interrupt();
    expect(key(input, 'Tab', 120).defaultPrevented).toBe(false);
  }
  expect(screen.getByRole('status').textContent).toBe('');
});
