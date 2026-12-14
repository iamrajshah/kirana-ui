function receiptFont(text: string) {
  if (/^[઀-૿]/u.test(text)) return 'Receipt Gujarati';
  if (/^[ऀ-ॿ₹]/u.test(text)) return 'Receipt Devanagari';
  return 'Receipt Latin';
}

/** PDF font subsets need explicit runs for scripts and the Indian rupee glyph. */
export const receiptPdfTextRuns = (value: string) =>
  (value.match(/[ऀ-ॿ₹]+|[઀-૿]+|[^ऀ-ॿ઀-૿₹]+/gu) ?? []).map((text) => ({
    text,
    family: receiptFont(text),
  }));
