import { useCallback, useRef } from 'react';

function available(element: HTMLElement | null): element is HTMLElement {
  return (
    !!element?.isConnected &&
    !element.matches(':disabled,[disabled]') &&
    !element.closest('[hidden],[inert],[aria-hidden="true"],.ion-page-hidden')
  );
}

/** Move focus only for an explicit disclosure, and leave a newer interaction alone. */
export function useDisclosureFocus() {
  const opener = useRef<HTMLElement | null>(null);
  const pending = useRef(false);
  const activeAtOpen = useRef<Element | null>(null);
  const content = useRef<HTMLElement | null>(null);
  const remember = useCallback((trigger: HTMLElement | null) => {
    opener.current = trigger;
    activeAtOpen.current = document.activeElement;
    content.current = null;
    pending.current = true;
  }, []);
  const enter = useCallback((field: HTMLElement | null) => {
    if (!field || !pending.current) return;
    pending.current = false;
    content.current = field.closest('[data-disclosure-content],form');
    const active = document.activeElement;
    if (
      active === activeAtOpen.current ||
      active === document.body ||
      active === opener.current ||
      opener.current?.contains(active)
    ) {
      field.focus();
    }
  }, []);
  const restore = useCallback((fallback?: HTMLElement | null) => {
    const trigger = opener.current;
    const previous = document.activeElement;
    pending.current = false;
    opener.current = null;
    if (
      content.current &&
      previous !== document.body &&
      previous !== trigger &&
      !content.current.contains(previous)
    )
      return;
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active !== previous && active !== document.body && active !== trigger) return;
      const target = available(trigger) ? trigger : fallback;
      if (available(target ?? null)) target?.focus({ preventScroll: true });
    });
  }, []);
  return { remember, enter, restore };
}
