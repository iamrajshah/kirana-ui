import { afterEach, describe, expect, it, vi } from 'vitest';
import { secureId } from './secureId';

describe('secure identifiers', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('uses platform randomness when an older WebView lacks randomUUID', () => {
    const getRandomValues = vi.fn((bytes: Uint8Array) => bytes.fill(15));
    vi.stubGlobal('crypto', { getRandomValues });
    expect(secureId()).toBe('0f'.repeat(16));
    expect(getRandomValues).toHaveBeenCalledOnce();
  });
});
