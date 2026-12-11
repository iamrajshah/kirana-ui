import { useTranslation } from 'react-i18next';
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import './FieldHelp.css';

export function FieldHelp({ label, text }: Readonly<{ label: string; text: string }>) {
  const { t } = useTranslation();
  const id = useId();
  const root = useRef<HTMLSpanElement>(null);
  const tooltip = useRef<HTMLSpanElement>(null);
  const [horizontalOffset, setHorizontalOffset] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = hovered || focused || pinned;
  const close = useCallback(() => {
    setHovered(false);
    setFocused(false);
    setPinned(false);
  }, []);
  useLayoutEffect(() => {
    if (!open) return;
    const fitWithinViewport = () => {
      const bounds = tooltip.current?.getBoundingClientRect();
      if (!bounds) return;
      let correction: number;
      if (bounds.left < 8) {
        correction = 8 - bounds.left;
      } else if (bounds.right > window.innerWidth - 8) {
        correction = window.innerWidth - 8 - bounds.right;
      } else {
        correction = 0;
      }
      if (correction) setHorizontalOffset((offset) => offset + correction);
    };
    fitWithinViewport();
    window.addEventListener('resize', fitWithinViewport);
    return () => window.removeEventListener('resize', fitWithinViewport);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) close();
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open, close]);
  return (
    <span
      ref={root}
      className="field-help"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        aria-label={t('common.fieldHelp', { field: label })}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onClick={() => (pinned ? close() : setPinned(true))}
        onKeyUp={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            close();
          } else if (event.key === 'Tab') {
            setPinned(false);
            setHovered(false);
          }
          event.stopPropagation();
        }}
      >
        ⓘ
      </button>
      {open && (
        <span
          ref={tooltip}
          id={id}
          role="tooltip"
          className="field-help__text"
          style={{ transform: `translateX(${horizontalOffset}px)` }}
        >
          {text}
        </span>
      )}
    </span>
  );
}
