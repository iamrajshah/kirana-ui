import React, { type PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DeviceLimitDialog } from './DeviceLimitDialog';
import type { ActiveDevice } from '@core/api/authApi';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, variables?: { limit?: number; date?: string }) =>
      [key, variables?.limit ?? variables?.date].filter((value) => value !== undefined).join(' '),
  }),
}));
vi.mock('@ionic/react', () => ({
  IonModal: ({
    children,
    isOpen,
    onDidDismiss,
  }: PropsWithChildren<{ isOpen: boolean; onDidDismiss: () => void }>) =>
    isOpen ? (
      <div role="dialog">
        {children}
        <button onClick={onDidDismiss}>Dismiss</button>
      </div>
    ) : null,
  IonButton: ({
    children,
    onClick,
    disabled,
  }: PropsWithChildren<React.ComponentProps<'button'>>) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));
afterEach(cleanup);
it('selects only the named device and shows its platform, last use and the shop limit', () => {
  const replace = vi.fn(),
    cancel = vi.fn();
  const devices: ActiveDevice[] = [
    { id: 'web', name: 'Office browser', platform: 'WEB', lastSeenAt: '2026-03-04T14:00:00Z' },
    {
      id: 'counter',
      name: 'Counter handset',
      platform: 'ANDROID',
      lastSeenAt: '2026-02-04T10:00:00Z',
    },
  ];
  const view = render(<DeviceLimitDialog details={null} onReplace={replace} onCancel={cancel} />);
  expect(screen.queryByRole('dialog')).toBeNull();
  view.rerender(
    <DeviceLimitDialog details={{ limit: 2, devices }} onReplace={replace} onCancel={cancel} />
  );
  expect(screen.getByText('security.deviceLimitDescription 2')).toBeTruthy();
  const row = screen.getByText('Counter handset').parentElement!;
  expect(row.textContent).toContain('security.platform.android');
  expect(row.textContent).toContain(new Date(devices[1].lastSeenAt).toLocaleString());
  fireEvent.click(within(row).getByRole('button', { name: 'security.replaceDevice' }));
  expect(replace).toHaveBeenCalledExactlyOnceWith(devices[1]);
  view.rerender(
    <DeviceLimitDialog details={{ limit: 2, devices }} busy onReplace={replace} onCancel={cancel} />
  );
  fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
  expect(cancel).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Dismiss'));
  expect(cancel).toHaveBeenCalledTimes(1);
});
