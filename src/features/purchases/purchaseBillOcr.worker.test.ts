import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { attemptPurchaseBillImageOcr, recognizePurchaseBillImage } from './purchaseBillOcr';

const ocr = vi.hoisted(() => ({ create: vi.fn(), recognize: vi.fn(), terminate: vi.fn() }));
vi.mock('tesseract.js', () => ({ default: { OEM: { LSTM_ONLY: 1 }, createWorker: ocr.create } }));
const file = new File(['local expense'], 'receipt.jpg', { type: 'image/jpeg' });

beforeEach(() => {
  ocr.create.mockReset();
  ocr.recognize.mockReset();
  ocr.terminate.mockReset();
  ocr.create.mockResolvedValue({ recognize: ocr.recognize, terminate: ocr.terminate });
  ocr.recognize.mockResolvedValue({ data: { text: '  Supplier invoice 485  ', confidence: 90 } });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads same-origin English OCR, reports engine progress and terminates the worker', async () => {
  const onProgress = vi.fn();
  await expect(recognizePurchaseBillImage(file, { onProgress })).resolves.toEqual({
    text: 'Supplier invoice 485',
    confidence: 0.9,
  });
  expect(ocr.create).toHaveBeenCalledWith(
    'eng',
    1,
    expect.objectContaining({
      workerPath: '/ocr/worker.min.js',
      corePath: '/ocr/core',
      langPath: '/ocr/lang',
      gzip: true,
    })
  );
  ocr.create.mock.calls[0][2].logger({ status: 'recognizing text', progress: 0.6 });
  expect(onProgress).toHaveBeenCalledWith({ status: 'recognizing text', progress: 0.6 });
  expect(ocr.recognize).toHaveBeenCalledWith(file);
  expect(ocr.terminate).toHaveBeenCalledOnce();
});

it('scales an oversized landscape photo without keeping the decoded bitmap or sending the original', async () => {
  const bitmap = { width: 4400, height: 1800, close: vi.fn() };
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage,
  } as unknown as CanvasRenderingContext2D);
  const jpeg = new Blob(['resize'], { type: 'image/jpeg' });
  const encode = vi
    .spyOn(HTMLCanvasElement.prototype, 'toBlob')
    .mockImplementation(function (callback) {
      callback(jpeg);
    });
  await recognizePurchaseBillImage(file);
  expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 2200, 900);
  expect(encode).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.9);
  expect(ocr.recognize).toHaveBeenCalledWith(jpeg);
  expect(bitmap.close).toHaveBeenCalledOnce();
});

it.each([
  [1800, 900],
  [4400, 2200],
])('can use the original photo without a canvas at %i by %i', async (width, height) => {
  const bitmap = { width, height, close: vi.fn() };
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  await recognizePurchaseBillImage(file);
  expect(ocr.recognize).toHaveBeenCalledWith(file);
  expect(bitmap.close).toHaveBeenCalledOnce();
});

it('releases the bitmap and offers manual review if JPEG encoding fails', async () => {
  const bitmap = { width: 4400, height: 2000, close: vi.fn() };
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(null));
  await expect(attemptPurchaseBillImageOcr(file)).resolves.toEqual({ status: 'UNAVAILABLE' });
  expect(bitmap.close).toHaveBeenCalledOnce();
  expect(ocr.create).not.toHaveBeenCalled();
});

it('distinguishes aborts before startup, during decoding, and during local recognition', async () => {
  const before = new AbortController();
  before.abort();
  await expect(recognizePurchaseBillImage(file, { signal: before.signal })).rejects.toMatchObject({
    name: 'AbortError',
  });
  const during = new AbortController();
  ocr.recognize.mockImplementationOnce(async () => {
    during.abort();
    return { data: { text: 'do not apply', confidence: 100 } };
  });
  ocr.terminate.mockRejectedValueOnce(new Error('already finished'));
  await expect(attemptPurchaseBillImageOcr(file, { signal: during.signal })).resolves.toEqual({
    status: 'CANCELLED',
  });
  expect(ocr.terminate).toHaveBeenCalledOnce();
  const decode = new AbortController();
  const bitmap = { width: 6000, height: 1000, close: vi.fn() };
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: () => decode.abort(),
  } as unknown as CanvasRenderingContext2D);
  await expect(attemptPurchaseBillImageOcr(file, { signal: decode.signal })).resolves.toEqual({
    status: 'CANCELLED',
  });
  expect(bitmap.close).toHaveBeenCalledOnce();
});
