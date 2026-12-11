import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createReceiptOutputService } from './outputService';
import type { ReceiptViewModel } from './types';

const bridge = vi.hoisted(() => ({ platform: 'web', nativeShare: vi.fn(), nativePrint: vi.fn() }));
vi.mock('@capacitor/core', () => ({
  Capacitor: {
    getPlatform: () => bridge.platform,
    isNativePlatform: () => bridge.platform !== 'web',
  },
}));
vi.mock('./nativePrintAdapter', () => ({ printNativePdf: bridge.nativePrint }));
vi.mock('./nativeShareAdapter', () => ({ shareNativePdf: bridge.nativeShare }));
const receipt = {
  invoiceNumber: 'SHOP/42',
  title: 'Receipt',
  supplier: { name: 'Counter' },
} as ReceiptViewModel;
const pdf = new Blob(['Synthetic receipt'], { type: 'application/pdf' });
const create = () => createReceiptOutputService({ createPdf: async () => pdf });

beforeEach(() => {
  bridge.platform = 'web';
  bridge.nativeShare.mockReset();
  bridge.nativePrint.mockReset();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static readonly createObjectURL = vi.fn(() => 'blob:receipt');
      static readonly revokeObjectURL = vi.fn();
    }
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'canShare');
  Reflect.deleteProperty(navigator, 'share');
  document.body.replaceChildren();
});

it('downloads a receipt through an anchor with a safe filename and releases the object URL', async () => {
  let saved: { file: string; href: string } | undefined;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    saved = { file: this.download, href: this.href };
  });
  const service = create();
  const result = await service.run('pdf', receipt);
  expect(result.phase).toBe('completed');
  expect(saved).toEqual({ file: 'SHOP-42.pdf', href: 'blob:receipt' });
  expect(URL.createObjectURL).toHaveBeenCalledWith(pdf);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:receipt');
});

it('sends an actual PDF File to the browser share sheet and downloads only on handoff failure', async () => {
  const canShare = vi.fn(() => true);
  const share = vi
    .fn()
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error('Share failed'));
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: canShare });
  Object.defineProperty(navigator, 'share', { configurable: true, value: share });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  const service = create();
  expect(await service.run('share', receipt)).toMatchObject({ phase: 'completed' });
  expect(click).not.toHaveBeenCalled();
  expect(canShare.mock.calls).toEqual(share.mock.calls);
  expect(share.mock.calls[0][0].files[0]).toMatchObject({
    name: 'SHOP-42.pdf',
    type: 'application/pdf',
  });
  expect(await service.run('share', receipt)).toMatchObject({
    phase: 'completed',
    fallbackDownloaded: true,
  });
  expect(click).toHaveBeenCalledOnce();
});

it.each(['error-event', 'print-exception', 'missing-window'])(
  'releases a failed print frame and lets the operator retry after %s',
  async (kind) => {
    const service = create();
    const result = service.run('print', receipt);
    const frame = await vi.waitFor(() => {
      const current = document.querySelector('iframe');
      expect(current).toBeTruthy();
      return current!;
    });
    if (kind === 'missing-window')
      Object.defineProperty(frame, 'contentWindow', { configurable: true, value: null });
    if (kind === 'print-exception') {
      vi.spyOn(frame.contentWindow!, 'focus').mockImplementation(() => undefined);
      vi.spyOn(frame.contentWindow!, 'print').mockImplementation(() => {
        throw new Error('Unavailable');
      });
    }
    frame.dispatchEvent(new Event(kind === 'error-event' ? 'error' : 'load'));
    expect(await result).toMatchObject({ phase: 'recoverable-error', action: 'print' });
    expect(document.querySelector('iframe')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledOnce();
    expect(service.reset()).toBe(true);
  }
);

it('delegates print and share to their iOS bridges and reports a native failure as recoverable', async () => {
  bridge.platform = 'ios';
  bridge.nativePrint.mockResolvedValue(true);
  const service = create();
  expect(await service.run('print', receipt, '58mm')).toMatchObject({ phase: 'completed' });
  expect(bridge.nativePrint).toHaveBeenCalledWith(pdf);
  expect(document.querySelector('iframe')).toBeNull();
  bridge.nativeShare
    .mockRejectedValueOnce(new Error('File unavailable'))
    .mockResolvedValueOnce(undefined);
  expect(await service.run('pdf', receipt)).toMatchObject({
    phase: 'recoverable-error',
    message: 'File unavailable',
  });
  expect(await service.run('pdf', receipt)).toMatchObject({ phase: 'completed' });
  expect(bridge.nativeShare).toHaveBeenCalledWith(pdf, 'SHOP-42.pdf', 'Receipt SHOP/42');
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});
