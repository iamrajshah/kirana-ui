import React, { useRef, useState } from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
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
function key(input: HTMLElement, key: string, time: number) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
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
