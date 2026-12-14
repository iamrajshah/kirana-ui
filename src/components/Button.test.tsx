import React, { type ButtonHTMLAttributes } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Button } from './Button';
vi.mock('@ionic/react', () => ({
  IonButton: ({
    fill,
    color,
    expand,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    fill?: string;
    color?: string;
    expand?: string;
  }) => <button {...props} data-fill={fill} data-color={color} data-expand={expand} />,
  IonSpinner: () => <span role="status">Loading</span>,
}));
afterEach(cleanup);
it.each([
  ['primary', 'primary', 'solid'],
  ['secondary', 'medium', 'solid'],
  ['success', 'success', 'solid'],
  ['danger', 'danger', 'solid'],
  ['outline', 'primary', 'outline'],
] as const)(
  'maps the %s action to its Ionic treatment and preserves the submit type',
  (variant, color, fill) => {
    const submit = vi.fn((e) => e.preventDefault());
    render(
      <form onSubmit={submit}>
        <Button type="submit" variant={variant} fullWidth>
          Complete
        </Button>
      </form>
    );
    const button = screen.getByRole('button');
    expect(button.dataset).toEqual(expect.objectContaining({ color, fill, expand: 'block' }));
    fireEvent.click(button);
    expect(submit).toHaveBeenCalledOnce();
  }
);
it.each([
  ['small', 'h-10'],
  ['default', 'h-12'],
  ['large', 'h-14'],
] as const)(
  'retains the %s touch target, field-error description and busy double-click protection',
  (size, css) => {
    const click = vi.fn();
    const view = render(
      <Button size={size} onClick={click} aria-invalid aria-describedby="error">
        Send
      </Button>
    );
    const button = screen.getByRole('button');
    expect(button.className).toContain(css);
    expect(button.getAttribute('aria-describedby')).toBe('error');
    expect(button.getAttribute('aria-invalid')).toBe('true');
    view.rerender(
      <Button loading size={size} onClick={click}>
        Send
      </Button>
    );
    expect(screen.getByRole('status')).toBeTruthy();
    fireEvent.click(button);
    expect(click).not.toHaveBeenCalled();
  }
);
