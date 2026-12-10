// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { notificationService } from '../core/services/notificationService';
import ToastContainer from './ToastContainer';

const device = vi.hoisted(() => ({ native: false }));
vi.mock('@core/auth/deviceIdentity', () => ({ isNativeMobile: () => device.native }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@ionic/react', () => ({
  IonIcon: () => null,
  IonToast: ({
    message,
    color,
    icon,
    onDidDismiss,
    buttons,
    cssClass,
  }: {
    message: string;
    color: string;
    icon: string;
    cssClass?: string;
    onDidDismiss: () => void;
    buttons: { text: string }[];
  }) => (
    <section aria-label={message} data-color={color} data-icon={icon} className={cssClass}>
      <button onClick={onDidDismiss}>{buttons[0].text}</button>
    </section>
  ),
}));
beforeEach(() => {
  device.native = false;
  window.history.replaceState(null, '', '/billing');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, '', '/');
});
it('deduplicates repeated counter warnings and exposes only one cashier notice until dismissal', async () => {
  render(<ToastContainer />);
  act(() => {
    notificationService.error('Stock changed', 0);
    notificationService.error('Stock changed', 0);
    notificationService.info('Customer selected', 1000);
  });
  expect((await screen.findByRole('alert')).textContent).toBe('Stock changed');
  expect(screen.queryByText('Customer selected')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'common.dismiss' }));
  expect(screen.getByRole('status').textContent).toBe('Customer selected');
  fireEvent.click(screen.getByRole('button'));
  expect(screen.queryByRole('button')).toBeNull();
});
it('preserves cashier focus while transient success expires and shows the subsequent warning', async () => {
  render(
    <>
      <input aria-label="Scanner" />
      <ToastContainer />
    </>
  );
  screen.getByRole('textbox').focus();
  act(() => notificationService.success('Saved', 5000));
  expect(await screen.findByText('Saved')).toBeTruthy();
  vi.useFakeTimers();
  act(() => {
    notificationService.warning('Price differs', 1200);
  });
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getByText('Price differs')).toBeTruthy();
  act(() => vi.advanceTimersByTime(1201));
  expect(screen.queryByText('Price differs')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('textbox'));
});
it('merges simultaneous invalid fields and replaces the previous persistent error', async () => {
  window.history.replaceState(null, '', '/offline-counter');
  render(
    <>
      <form aria-label="Supplier">
        <label>
          Shop name
          <input required />
        </label>
        <select aria-label="GST state" required>
          <option value="" />
        </select>
      </form>
      <ToastContainer />
    </>
  );
  act(() => notificationService.error('Prior invalid field', 0));
  await screen.findByText('Prior invalid field');
  fireEvent.invalid(screen.getByRole('textbox'));
  fireEvent.invalid(screen.getByRole('combobox'));
  await screen.findByText(/Shop name/, { selector: 'span' });
  const message = screen.getByRole('alert').textContent;
  expect(message).toContain('Shop name:');
  expect(message).toContain('GST state:');
  expect(screen.queryByText('Prior invalid field')).toBeNull();
});
it.each([
  ['/customers', false],
  ['/billing', true],
] as const)('shows independent platform toasts on %s when native is %s', async (path, native) => {
  device.native = native;
  window.history.replaceState(null, '', path);
  render(<ToastContainer />);
  act(() => {
    notificationService.success('Saved');
    notificationService.warning('Warning');
    notificationService.info('Loaded');
    notificationService.error('Invalid', 0);
  });
  const messages = [
    ['Saved', 'success'],
    ['Warning', 'warning'],
    ['Loaded', 'primary'],
    ['Invalid', 'danger'],
  ];
  for (const [label, color] of messages) {
    const toast = await screen.findByRole('region', { name: label });
    expect(toast.dataset.color).toBe(color);
    expect(toast.dataset.icon).toBeTruthy();
  }
  const invalid = screen.getByRole('region', { name: 'Invalid' });
  expect(invalid.className).toBe('validation-toast');
  fireEvent.click(invalid.querySelector('button')!);
  expect(screen.queryByRole('region', { name: 'Invalid' })).toBeNull();
  expect(screen.getAllByRole('region')).toHaveLength(3);
});
