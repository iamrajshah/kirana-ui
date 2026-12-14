import React, { type ButtonHTMLAttributes, type PropsWithChildren } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BarcodeScannerComponent } from './BarcodeScanner';

const scannerMocks = vi.hoisted(() => ({
  isPlatform: vi.fn(() => true),
  checkPermission: vi.fn(),
  prepare: vi.fn(),
  hideBackground: vi.fn(),
  showBackground: vi.fn(),
  startScan: vi.fn(),
  stopScan: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('ionicons/icons', () => ({ camera: 'camera' }));

vi.mock('@ionic/react', () => ({
  isPlatform: scannerMocks.isPlatform,
  IonIcon: () => null,
  IonButton: ({
    children,
    onClick,
    disabled,
    type,
    'aria-label': ariaLabel,
  }: PropsWithChildren<ButtonHTMLAttributes<HTMLButtonElement>>) => (
    <button onClick={onClick} disabled={disabled} type={type} aria-label={ariaLabel}>
      {children}
    </button>
  ),
}));

vi.mock('@capacitor-community/barcode-scanner', () => ({
  BarcodeScanner: scannerMocks,
}));

beforeEach(() => {
  vi.clearAllMocks();
  scannerMocks.prepare.mockResolvedValue(undefined);
  scannerMocks.hideBackground.mockResolvedValue(undefined);
  scannerMocks.showBackground.mockResolvedValue(undefined);
  scannerMocks.stopScan.mockResolvedValue(undefined);
  scannerMocks.startScan.mockResolvedValue({ hasContent: false });
});

afterEach(() => {
  document.body.classList.remove('scanner-active');
  cleanup();
});

describe('BarcodeScannerComponent', () => {
  it('keeps first-use scanning available and requests camera permission on tap', async () => {
    scannerMocks.checkPermission
      .mockResolvedValueOnce({ granted: false, neverAsked: true })
      .mockResolvedValueOnce({ granted: true, asked: true });

    render(<BarcodeScannerComponent onScan={vi.fn()} />);

    const scanButton = await screen.findByRole('button', {
      name: 'foundation.barcode.startCamera',
    });
    expect((scanButton as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(scanButton);

    await waitFor(() =>
      expect(scannerMocks.checkPermission).toHaveBeenLastCalledWith({ force: true })
    );
  });

  it('stops an active native scan when the component unmounts', async () => {
    scannerMocks.checkPermission.mockResolvedValue({ granted: true });
    scannerMocks.startScan.mockReturnValue(new Promise(() => undefined));

    const view = render(<BarcodeScannerComponent onScan={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'foundation.barcode.startCamera' }));

    await waitFor(() => expect(scannerMocks.startScan).toHaveBeenCalledTimes(1));
    expect(document.body.classList.contains('scanner-active')).toBe(true);

    view.unmount();

    await waitFor(() => expect(scannerMocks.showBackground).toHaveBeenCalled());
    expect(scannerMocks.stopScan).toHaveBeenCalled();
    expect(document.body.classList.contains('scanner-active')).toBe(false);
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}
it.each(['prepare', 'hideBackground'] as const)(
  'cancels during %s without starting a camera behind the next screen',
  async (stage) => {
    const pending = deferred<void>();
    scannerMocks.checkPermission.mockResolvedValue({ granted: true });
    scannerMocks[stage].mockReturnValue(pending.promise);
    const onScan = vi.fn();
    const view = render(<BarcodeScannerComponent onScan={onScan} />);
    fireEvent.click(screen.getByRole('button', { name: 'foundation.barcode.startCamera' }));
    await waitFor(() => expect(scannerMocks[stage]).toHaveBeenCalledOnce());
    view.unmount();
    await act(async () => pending.resolve());
    expect(scannerMocks.startScan).not.toHaveBeenCalled();
    expect(scannerMocks.stopScan).toHaveBeenCalledOnce();
    expect(scannerMocks.showBackground).toHaveBeenCalledOnce();
    expect(document.body.classList.contains('scanner-active')).toBe(false);
    expect(onScan).not.toHaveBeenCalled();
  }
);
it('ignores a cancelled camera result and releases the plugin even if background restoration fails', async () => {
  const pending = deferred<{ hasContent: boolean; content: string }>();
  const onScan = vi.fn();
  scannerMocks.checkPermission.mockResolvedValue({ granted: true });
  scannerMocks.startScan.mockReturnValue(pending.promise);
  scannerMocks.showBackground.mockRejectedValue(new Error('background failed'));
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    render(<BarcodeScannerComponent onScan={onScan} />);
    fireEvent.click(screen.getByRole('button', { name: 'foundation.barcode.startCamera' }));
    await waitFor(() => expect(scannerMocks.startScan).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole('button', { name: 'foundation.barcode.cancelScan' }));
    await waitFor(() => expect(scannerMocks.stopScan).toHaveBeenCalledOnce());
    await act(async () => pending.resolve({ hasContent: true, content: 'obsolete barcode' }));
    expect(onScan).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'foundation.barcode.startCamera' })).toBeTruthy();
  } finally {
    log.mockRestore();
  }
});
it('delivers one native scan and restores the webview when the camera returns content', async () => {
  const onScan = vi.fn();
  scannerMocks.checkPermission.mockResolvedValue({ granted: true });
  scannerMocks.startScan.mockResolvedValue({ hasContent: true, content: '8901234567890' });
  render(<BarcodeScannerComponent onScan={onScan} />);
  fireEvent.click(screen.getByRole('button', { name: 'foundation.barcode.startCamera' }));
  await waitFor(() => expect(onScan).toHaveBeenCalledWith('8901234567890'));
  await waitFor(() => expect(scannerMocks.stopScan).toHaveBeenCalledOnce());
  expect(document.body.classList.contains('scanner-active')).toBe(false);
});
it.each([
  [{ denied: true }, 'foundation.barcode.permissionDenied', true],
  [{ restricted: true }, 'foundation.barcode.permissionRequired', true],
  [{ neverAsked: true }, 'foundation.barcode.permissionRequired', false],
] as const)(
  'handles an unsuccessful camera permission request (%o)',
  async (permission, label, blocked) => {
    scannerMocks.checkPermission
      .mockResolvedValueOnce({ neverAsked: true })
      .mockResolvedValueOnce(permission);
    const onError = vi.fn();
    render(<BarcodeScannerComponent onScan={vi.fn()} onError={onError} />);
    fireEvent.click(screen.getByRole('button', { name: 'foundation.barcode.startCamera' }));
    await waitFor(() => expect(onError).toHaveBeenCalledWith(label));
    const start = await screen.findByRole('button', { name: 'foundation.barcode.startCamera' });
    expect((start as HTMLButtonElement).disabled).toBe(blocked);
    expect(scannerMocks.prepare).not.toHaveBeenCalled();
  }
);

it('leaves the desktop barcode workflow to the keyboard without opening the camera', async () => {
  scannerMocks.isPlatform.mockReturnValueOnce(false);
  render(<BarcodeScannerComponent onScan={vi.fn()} />);
  expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
  expect(scannerMocks.checkPermission).not.toHaveBeenCalled();
});
it('ignores a permission grant after cancellation and admits the next scan', async () => {
  const pending = deferred<{ granted: boolean }>();
  scannerMocks.checkPermission
    .mockResolvedValueOnce({ neverAsked: true })
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValue({ granted: true });
  const onScan = vi.fn();
  render(<BarcodeScannerComponent onScan={onScan} />);
  fireEvent.click(screen.getByRole('button', { name: 'foundation.barcode.startCamera' }));
  fireEvent.click(await screen.findByRole('button', { name: 'foundation.barcode.cancelScan' }));
  await act(async () => pending.resolve({ granted: true }));
  expect(scannerMocks.prepare).not.toHaveBeenCalled();
  scannerMocks.startScan.mockResolvedValue({ hasContent: true, content: 'fresh' });
  fireEvent.click(await screen.findByRole('button', { name: 'foundation.barcode.startCamera' }));
  await waitFor(() => expect(onScan.mock.calls).toEqual([['fresh']]));
});
it('waits for a cancelled camera to fully stop before starting on the next screen', async () => {
  const stop = deferred<void>();
  const oldRead = deferred<{ hasContent: boolean; content: string }>();
  scannerMocks.checkPermission.mockResolvedValue({ granted: true });
  scannerMocks.startScan
    .mockReturnValueOnce(oldRead.promise)
    .mockResolvedValue({ hasContent: true, content: 'new' });
  scannerMocks.stopScan.mockReturnValueOnce(stop.promise);
  const oldScan = vi.fn(),
    newScan = vi.fn();
  const first = render(<BarcodeScannerComponent onScan={oldScan} />);
  fireEvent.click(screen.getByRole('button', { name: 'foundation.barcode.startCamera' }));
  await waitFor(() => expect(scannerMocks.startScan).toHaveBeenCalledOnce());
  first.unmount();
  render(<BarcodeScannerComponent onScan={newScan} />);
  fireEvent.click(screen.getByRole('button', { name: 'foundation.barcode.startCamera' }));
  await waitFor(() => expect(scannerMocks.stopScan).toHaveBeenCalledOnce());
  expect(scannerMocks.startScan).toHaveBeenCalledTimes(1);
  await act(async () => stop.resolve());
  await waitFor(() => expect(newScan.mock.calls).toEqual([['new']]));
  await act(async () => oldRead.resolve({ hasContent: true, content: 'stale' }));
  expect(oldScan).not.toHaveBeenCalled();
});
it.each([
  [new Error('camera busy'), 'camera busy'],
  ['native error', 'foundation.barcode.scanFailed'],
])('makes the scanner available again after a plugin error', async (error, message) => {
  scannerMocks.checkPermission.mockResolvedValue({ granted: true });
  scannerMocks.startScan.mockRejectedValueOnce(error);
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const onError = vi.fn(),
      onScan = vi.fn();
    render(<BarcodeScannerComponent onScan={onScan} onError={onError} />);
    fireEvent.click(screen.getByRole('button', { name: 'foundation.barcode.startCamera' }));
    await waitFor(() => expect(onError).toHaveBeenCalledWith(message));
    const start = await screen.findByRole('button', { name: 'foundation.barcode.startCamera' });
    expect((start as HTMLButtonElement).disabled).toBe(false);
    expect(onScan).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
