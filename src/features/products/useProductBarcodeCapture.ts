import { useEffect, useRef, type RefObject } from 'react';

/** Product-form-only HID capture. Ordinary typing/Enter keeps its normal behavior. */
export function useProductBarcodeCapture(
  enabled: boolean,
  onScan: (value: string) => void,
  root: RefObject<HTMLElement>
) {
  const callback = useRef(onScan);
  callback.current = onScan;
  useEffect(() => {
    if (!enabled) return;
    let code = '',
      previous = 0,
      input: HTMLInputElement | null = null,
      original = '';
    const reset = () => {
      code = '';
      previous = 0;
      input = null;
      original = '';
    };
    const keydown = (event: KeyboardEvent) => {
      const form = root.current;
      const path = event.composedPath();
      if (
        !form ||
        form.closest('[aria-hidden="true"]') ||
        document.visibilityState === 'hidden' ||
        !path.includes(form) ||
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey
      ) {
        reset();
        return;
      }
      const target = path.find((node) => node instanceof HTMLInputElement) as
        | HTMLInputElement
        | undefined;
      if (!target || target.type === 'checkbox') {
        reset();
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        const scanned = code;
        if (scanned.length >= 4 && event.timeStamp - previous <= 35 && input === target) {
          event.preventDefault();
          event.stopImmediatePropagation();
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
            target,
            original
          );
          target.dispatchEvent(new Event('input', { bubbles: true }));
          const ion = target.closest('ion-input');
          if (ion) {
            ion.value = original;
            ion.dispatchEvent(
              new CustomEvent('ionInput', { detail: { value: original }, bubbles: true })
            );
          }
          if (scanned.length <= 50) callback.current(scanned);
        }
        reset();
        return;
      }
      if (event.key.length !== 1 || event.repeat) {
        reset();
        return;
      }
      if (event.timeStamp - previous > 35 || input !== target) {
        code = '';
        original = target.value;
        input = target;
      }
      // Keep one overflow character so a long scan cannot become a valid suffix.
      if (code.length <= 50) code += event.key;
      previous = event.timeStamp;
    };
    window.addEventListener('keydown', keydown, true);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('keydown', keydown, true);
      window.removeEventListener('blur', reset);
    };
  }, [enabled, root]);
}
