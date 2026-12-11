import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDisclosureFocus } from './useDisclosureFocus';

function Fields() {
  const focus = useDisclosureFocus();
  const [shown, setShown] = React.useState(false);
  const fallback = React.useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={fallback}>Fallback</button>
      <button
        onClick={(event) => {
          focus.remember(event.currentTarget);
          setShown(true);
        }}
      >
        Open
      </button>
      {shown && (
        <>
          <input aria-label="Name" ref={focus.enter} />
          <button
            onClick={() => {
              setShown(false);
              focus.restore(fallback.current);
            }}
          >
            Cancel
          </button>
        </>
      )}
      <button>Other</button>
    </>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe('focus for an explicitly opened editor', () => {
  let frame: FrameRequestCallback;
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
      frame = fn;
      return 1;
    });
  });
  it('enters the named field and returns to the opener on cancellation', () => {
    render(<Fields />);
    const opener = screen.getByText('Open');
    opener.focus();
    act(() => opener.click());
    expect(document.activeElement).toBe(screen.getByLabelText('Name'));
    act(() => screen.getByText('Cancel').click());
    act(() => frame(0));
    expect(document.activeElement).toBe(opener);
  });
  it('leaves a newer interaction alone during entry and restoration', () => {
    render(<Fields />);
    const other = screen.getByText('Other');
    act(() => {
      screen.getByText('Open').click();
      other.focus();
    });
    expect(document.activeElement).toBe(other);
    screen.getByLabelText('Name').focus();
    act(() => screen.getByText('Cancel').click());
    other.focus();
    act(() => frame(0));
    expect(document.activeElement).toBe(other);
  });
  it('uses the supplied fallback if the opener is disabled', () => {
    render(<Fields />);
    const opener = screen.getByText<HTMLButtonElement>('Open');
    act(() => opener.click());
    opener.disabled = true;
    act(() => screen.getByText('Cancel').click());
    act(() => frame(0));
    expect(document.activeElement).toBe(screen.getByText('Fallback'));
  });
});
