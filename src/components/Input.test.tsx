import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Input } from './Input';

vi.mock('ionicons/icons', () => ({
  eye: 'eye',
  eyeOff: 'eye-off',
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) =>
      ({
        'common.showPassword': 'Show password',
        'common.hidePassword': 'Hide password',
      })[key] ?? key,
  }),
}));

vi.mock('@ionic/react', () => ({
  IonInput: ({
    label,
    type,
    value,
    required,
    disabled,
    onKeyDown,
    onInvalid,
    onIonInput,
    'aria-invalid': invalid,
    'aria-describedby': description,
  }: {
    label: string;
    type: string;
    value: string;
    required?: boolean;
    disabled?: boolean;
    onKeyDown: React.KeyboardEventHandler<HTMLInputElement>;
    onInvalid: React.FormEventHandler<HTMLInputElement>;
    onIonInput: (event: { detail: { value?: string } }) => void;
    'aria-invalid'?: boolean;
    'aria-describedby'?: string;
  }) => (
    <input
      aria-label={label}
      type={type}
      value={value}
      disabled={disabled}
      required={required}
      aria-invalid={invalid}
      aria-describedby={description}
      onKeyDown={onKeyDown}
      onInvalid={onInvalid}
      onChange={(event) => onIonInput({ detail: { value: event.target.value || undefined } })}
    />
  ),
  IonIcon: ({ icon }: { icon: string }) => <img src={icon} alt="" />,
}));

afterEach(cleanup);

describe('Input password visibility', () => {
  it('keeps the visibility icon synchronized with the password state', () => {
    render(<Input label="Password" value="secret" onChange={vi.fn()} type="password" />);

    const input = screen.getByLabelText('Password');
    const toggle = screen.getByRole('button', { name: 'Show password' });
    const visibilityIcon = toggle.querySelector('img');

    expect(input.getAttribute('type')).toBe('password');
    expect(visibilityIcon?.getAttribute('src')).toBe('eye-off');

    fireEvent.click(toggle);

    expect(input.getAttribute('type')).toBe('text');
    const updatedToggle = screen.getByRole('button', { name: 'Hide password' });
    expect(updatedToggle.querySelector('img')?.getAttribute('src')).toBe('eye');
    expect(updatedToggle).toBe(toggle);
  });

  it('keeps each password field visibility independent', () => {
    render(
      <>
        <Input label="Current password" value="current" onChange={vi.fn()} type="password" />
        <Input label="New password" value="new" onChange={vi.fn()} type="password" />
        <Input label="Confirm password" value="confirm" onChange={vi.fn()} type="password" />
      </>
    );

    fireEvent.click(screen.getAllByRole('button', { name: 'Show password' })[0]);

    expect(screen.getByLabelText('Current password').getAttribute('type')).toBe('text');
    expect(screen.getByLabelText('New password').getAttribute('type')).toBe('password');
    expect(screen.getByLabelText('Confirm password').getAttribute('type')).toBe('password');
  });
});

it('announces browser and server validation against the correct required field, and clears its native error when edited', () => {
  const onChange = vi.fn();
  const view = render(
    <Input
      label="Store email"
      required
      type="email"
      value=""
      onChange={onChange}
      help="Used for receipts"
    />
  );
  const input = screen.getByLabelText('Store email *') as HTMLInputElement;
  input.setCustomValidity('A valid store email is required');
  fireEvent.invalid(input);
  const native = screen.getByText('A valid store email is required');
  expect(input.getAttribute('aria-describedby')).toBe(native.id);
  expect(input.getAttribute('aria-invalid')).toBe('true');
  view.rerender(
    <Input
      label="Store email *"
      required
      type="email"
      value=""
      error="This email is already in use"
      onChange={onChange}
    />
  );
  expect(screen.getByText('This email is already in use').id).toBe(native.id);
  fireEvent.change(input, { target: { value: 'shop@example.test' } });
  expect(onChange).toHaveBeenLastCalledWith('shop@example.test');
  view.rerender(
    <Input label="Store email" type="email" value="shop@example.test" onChange={onChange} />
  );
  expect(input.hasAttribute('aria-invalid')).toBe(false);
  fireEvent.change(input, { target: { value: '' } });
  expect(onChange).toHaveBeenLastCalledWith('');
});

it('runs the product scan action only on an unhandled Enter outside IME composition', () => {
  const onEnter = vi.fn();
  const onKeyDown = vi.fn();
  const view = render(
    <Input label="Barcode" value="123" onChange={vi.fn()} onEnter={onEnter} onKeyDown={onKeyDown} />
  );
  const input = screen.getByLabelText('Barcode');
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  expect(onEnter).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onEnter).toHaveBeenCalledOnce();
  view.rerender(
    <Input
      label="Barcode"
      value="123"
      onChange={vi.fn()}
      onEnter={onEnter}
      onKeyDown={(e) => e.preventDefault()}
    />
  );
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onEnter).toHaveBeenCalledOnce();
  expect(onKeyDown).toHaveBeenCalledTimes(3);
});
