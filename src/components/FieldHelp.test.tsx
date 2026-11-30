import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FieldHelp } from './FieldHelp';
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, args: { field: string }) => 'Help: ' + args.field }),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it('explains a field with hover, keyboard focus/Escape and touch click', () => {
  render(<FieldHelp label="Cost" text="75 plus 5 equals 80 per unit" />);
  const button = screen.getByRole('button', { name: 'Help: Cost' });
  fireEvent.mouseEnter(button.parentElement!);
  expect(screen.getByRole('tooltip').textContent).toContain('75 plus 5');
  fireEvent.mouseLeave(button.parentElement!);
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.focus(button);
  expect(screen.getByRole('tooltip')).toBeTruthy();
  fireEvent.keyDown(button, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.click(button);
  expect(screen.getByRole('tooltip')).toBeTruthy();
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole('tooltip')).toBeNull();
});
it('keeps help within the viewport when its field is near either edge', () => {
  let left = -144;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
    x: left,
    y: 0,
    left,
    right: left + 280,
    top: 0,
    bottom: 80,
    width: 280,
    height: 80,
    toJSON: () => ({}),
  }));
  render(<FieldHelp label="MRP" text="Maximum retail price" />);
  fireEvent.click(screen.getByRole('button', { name: 'Help: MRP' }));
  expect(screen.getByRole('tooltip').style.transform).toBe('translateX(152px)');
  left = window.innerWidth - 200;
  fireEvent.resize(window);
  expect(screen.getByRole('tooltip').style.transform).toBe('translateX(64px)');
});
