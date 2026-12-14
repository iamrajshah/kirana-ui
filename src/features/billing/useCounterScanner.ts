import { useEffect, useRef } from 'react';
import './counterWork.translations';

// Ionic retains dismissed overlay wrappers in the DOM. Only a visible overlay
// should suspend counter capture, including when its wrapper is hidden.
const hasActiveOverlay = (): boolean =>
  Array.from(
    document.querySelectorAll<HTMLElement>(
      '[data-selection-popup], [role="dialog"][aria-modal="true"],ion-modal.show-modal,ion-alert.overlay-presented,ion-action-sheet.overlay-presented,ion-loading.overlay-presented'
    )
  ).some((overlay) => {
    for (let node: HTMLElement | null = overlay; node; node = node.parentElement) {
      if (
        node.hidden ||
        node.getAttribute('aria-hidden') === 'true' ||
        node.classList.contains('overlay-hidden')
      )
        return false;
      const style = getComputedStyle(node);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.visibility === 'collapse'
      )
        return false;
    }
    return true;
  });

const MAX_KEY_INTERVAL_MS = 80;
const MAX_BARCODE_LENGTH = 128;
const MIN_BARCODE_LENGTH = 4;

class BarcodeFrame {
  private code = '';
  private lastKeyAt: number | undefined;
  private fastKeys = 0;
  private fastPairs = 0;
  private keyCount = 0;
  private looksLikeScan = false;
  private interrupted = false;

  get active() {
    return this.lastKeyAt !== undefined;
  }

  reset() {
    this.code = '';
    this.lastKeyAt = undefined;
    this.fastKeys = 0;
    this.fastPairs = 0;
    this.keyCount = 0;
    this.looksLikeScan = false;
    this.interrupted = false;
  }

  interrupt() {
    if (this.active) this.interrupted = true;
    this.fastKeys = 0;
  }

  private checkTiming(at: number) {
    if (this.lastKeyAt !== undefined && at - this.lastKeyAt > MAX_KEY_INTERVAL_MS) this.interrupt();
  }

  append(key: string, at: number) {
    this.checkTiming(at);
    this.lastKeyAt = at;
    this.keyCount++;
    this.fastKeys++;
    if (this.fastKeys > 1) this.fastPairs++;
    if (this.fastKeys >= MIN_BARCODE_LENGTH) this.looksLikeScan = true;
    if (this.code.length === MAX_BARCODE_LENGTH) this.interrupted = true;
    if (!this.interrupted) this.code += key;
  }

  finish(at: number) {
    this.checkTiming(at);
    // Two short, fast runs separated by a gap can still be one interrupted scanner frame.
    const splitScan =
      this.interrupted && this.keyCount >= MIN_BARCODE_LENGTH && this.fastPairs >= 2;
    const completed =
      this.looksLikeScan || splitScan ? { code: this.code, interrupted: this.interrupted } : null;
    this.reset();
    return completed;
  }
}

function editingField(event: KeyboardEvent) {
  return event
    .composedPath()
    .some(
      (node) =>
        node instanceof HTMLElement &&
        (node.matches('input,textarea,select,[contenteditable]:not([contenteditable="false"])') ||
          node.isContentEditable)
    );
}

function captureBlocked(event: KeyboardEvent, checkOverlay: boolean) {
  return (
    event.defaultPrevented ||
    event.isComposing ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    editingField(event) ||
    document.visibilityState === 'hidden' ||
    (checkOverlay && hasActiveOverlay())
  );
}

// A gap invalidates the complete frame until its terminator. A surviving suffix may identify another SKU.
export const useCounterScanner = (
  enabled: boolean,
  onScan: (code: string) => void,
  onInterrupted?: () => void
) => {
  const callbacks = useRef({ onScan, onInterrupted });
  callbacks.current = { onScan, onInterrupted };

  useEffect(() => {
    if (!enabled) return;
    const frame = new BarcodeFrame();
    const interrupt = () => frame.interrupt();
    const keydown = (event: KeyboardEvent) => {
      const terminator = event.key === 'Enter' || event.key === 'Tab';
      if (captureBlocked(event, !frame.active || terminator)) {
        if (terminator) frame.reset();
        else interrupt();
        return;
      }
      if (terminator) {
        const result = frame.finish(event.timeStamp);
        if (!result) return;
        event.preventDefault();
        event.stopPropagation();
        if (result.interrupted) callbacks.current.onInterrupted?.();
        else callbacks.current.onScan(result.code);
        return;
      }
      if (event.key === 'Shift') {
        // Real keyboard scanners may press Shift to produce uppercase letters or punctuation.
        return;
      } else if (event.key.length === 1 && !event.repeat) {
        frame.append(event.key, event.timeStamp);
      } else {
        interrupt();
      }
    };
    document.addEventListener('keydown', keydown, true);
    document.addEventListener('visibilitychange', interrupt);
    document.addEventListener('focusin', interrupt);
    return () => {
      document.removeEventListener('keydown', keydown, true);
      document.removeEventListener('visibilitychange', interrupt);
      document.removeEventListener('focusin', interrupt);
    };
  }, [enabled]);
};
