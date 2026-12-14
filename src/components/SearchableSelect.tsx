import { focusNextEditable } from './keyboardNavigation';
import React, { useId, useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import './SearchableSelect.css';
import { useTranslation } from 'react-i18next';

type Props<T extends string | readonly string[]> = {
  label: string;
  hideLabel?: boolean;
  id?: string;
  name?: string;
  ariaLabelledBy?: string;
  multiple?: boolean;
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: string; label: string; disabled?: boolean }[];
  onSearch?: (query: string) => void;
  onCreate?: () => void;
  createLabel?: string;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  error?: string;
};

function menuPosition(box: DOMRect): React.CSSProperties {
  const gap = 4;
  const above = box.top - gap;
  const below = window.innerHeight - box.bottom - gap;
  const flip = below < 240 && above > below;
  const width = Math.min(box.width, 384, window.innerWidth - 16);
  return {
    ...(flip ? { bottom: window.innerHeight - box.top + gap } : { top: box.bottom + gap }),
    left: Math.max(8, Math.min(box.left, window.innerWidth - width - 8)),
    width,
    maxHeight: Math.max(0, Math.min(240, flip ? above : below)),
  };
}

export function SearchableSelect<T extends string | readonly string[]>({
  id: suppliedId,
  name,
  ariaLabelledBy,
  multiple,
  label,
  hideLabel,
  value,
  onChange,
  options,
  onSearch,
  onCreate,
  createLabel,
  disabled,
  required,
  placeholder,
  error,
}: Readonly<Props<T>>) {
  const { t } = useTranslation();
  const generatedId = useId();
  const id = suppliedId ?? generatedId;
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<React.CSSProperties>({ visibility: 'hidden' });
  useEffect(() => {
    const input = inputRef.current;
    const missing = multiple ? value.length === 0 : !value;
    input?.setCustomValidity(required && missing ? t('customers.fillRequiredFields') : '');
  }, [required, value, multiple, t]);
  useLayoutEffect(() => {
    if (!open) return;
    const input = inputRef.current;
    if (!input) return;
    setPosition(menuPosition(input.getBoundingClientRect()));
    const content = input.closest('ion-content');
    const scrollBoundary = input.closest('ion-modal,[role="dialog"]') ?? content;
    const closeOnScroll = (event: Event) => {
      if (event.target instanceof Node && popupRef.current?.contains(event.target)) return;
      if (scrollBoundary) {
        const anchor = input.getBoundingClientRect();
        const bounds = scrollBoundary.getBoundingClientRect();
        if (
          anchor.bottom > Math.max(0, bounds.top) &&
          anchor.top < Math.min(window.innerHeight, bounds.bottom)
        ) {
          setPosition(menuPosition(anchor));
          return;
        }
      }
      setOpen(false);
    };
    const closeOutside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !input.contains(event.target) &&
        !popupRef.current?.contains(event.target)
      )
        setOpen(false);
    };
    const close = () => setOpen(false);
    const page = input.closest('ion-page,.ion-page');
    const observer = new MutationObserver(() => {
      if (
        page?.classList.contains('ion-page-hidden') ||
        page?.getAttribute('aria-hidden') === 'true'
      )
        close();
    });
    if (page)
      observer.observe(page, { attributes: true, attributeFilter: ['class', 'aria-hidden'] });
    let disposed = false;
    let scrollElement: HTMLElement | undefined;
    if (content?.getScrollElement)
      void content
        .getScrollElement()
        .then((element) => {
          if (disposed) return;
          scrollElement = element;
          element.addEventListener('scroll', closeOnScroll, { passive: true });
        })
        .catch(() => undefined);
    window.addEventListener('scroll', closeOnScroll, true);
    window.addEventListener('resize', close);
    document.addEventListener('pointerdown', closeOutside, true);
    return () => {
      disposed = true;
      observer.disconnect();
      scrollElement?.removeEventListener('scroll', closeOnScroll);
      window.removeEventListener('scroll', closeOnScroll, true);
      window.removeEventListener('resize', close);
      document.removeEventListener('pointerdown', closeOutside, true);
    };
  }, [open]);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  useEffect(() => {
    const popup = popupRef.current;
    const option = document.getElementById(`${id}-${highlight}`);
    if (!open || !popup || !option) return;
    const bounds = popup.getBoundingClientRect();
    const row = option.getBoundingClientRect();
    if (row.bottom > bounds.bottom) popup.scrollTop += row.bottom - bounds.bottom;
    else if (row.top < bounds.top) popup.scrollTop -= bounds.top - row.top;
  }, [id, highlight, open]);
  const selectedCache = useRef<{ value: string; label: string }>(undefined);
  const selected =
    options.find((option) => option.value === value) ??
    (selectedCache.current?.value === value ? selectedCache.current : undefined);
  if (selected) selectedCache.current = selected;
  const results = options
    .filter((option) => option.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    .slice(0, 20);
  const choose = (next: string) => {
    if (disabled || options.find((option) => option.value === next)?.disabled) return;
    selectedCache.current = options.find((option) => option.value === next);
    let nextValue: string | readonly string[];
    if (multiple) {
      if (Array.isArray(value) && value.includes(next)) {
        nextValue = value.filter((item) => item !== next);
      } else {
        nextValue = [...(Array.isArray(value) ? value : []), next];
      }
    } else {
      nextValue = next;
    }
    onChange(nextValue as T);
    if (multiple) return;
    setOpen(false);
    setQuery('');
    onSearch?.('');
  };
  const displayValue = () => {
    if (open) {
      return query;
    }
    if (multiple) {
      return options
        .filter((option) => Array.isArray(value) && value.includes(option.value))
        .map((option) => option.label)
        .join(', ');
    }
    return selected?.label ?? '';
  };
  return (
    <div
      className={hideLabel ? 'relative' : 'mb-4 relative'}
      onBlur={(event) => {
        if (
          !event.currentTarget.contains(event.relatedTarget as Node | null) &&
          !document.getElementById(`${id}-popup`)?.contains(event.relatedTarget as Node | null)
        )
          setOpen(false);
      }}
    >
      {label && !hideLabel && (
        <label htmlFor={id} className="block mb-2 font-medium">
          {label}
          {required ? ' *' : ''}
        </label>
      )}
      <input
        ref={inputRef}
        required={required}
        id={id}
        name={name}
        aria-label={label || undefined}
        aria-labelledby={ariaLabelledBy}
        aria-required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && results[highlight] ? `${id}-${highlight}` : undefined}
        disabled={disabled}
        autoComplete="off"
        placeholder={open ? selected?.label || placeholder : placeholder}
        value={displayValue()}
        style={{
          background: 'var(--ion-item-background, var(--ion-background-color))',
          color: 'var(--ion-text-color)',
        }}
        className="selection-input"
        onClick={() => {
          if (!open) {
            setOpen(true);
            setQuery('');
            setHighlight(0);
            onSearch?.('');
          }
        }}
        onFocus={() => {
          setOpen(true);
          setQuery('');
          setHighlight(0);
          onSearch?.('');
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setHighlight(0);
          onSearch?.(event.target.value.trim());
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) {
              setQuery('');
              setHighlight(0);
              onSearch?.('');
              setOpen(true);
              return;
            }
            setHighlight((index) => {
              const direction = event.key === 'ArrowDown' ? 1 : -1;
              for (
                let next = index + direction;
                next >= 0 && next < results.length;
                next += direction
              ) {
                if (!results[next].disabled) return next;
              }
              return index;
            });
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            if (open && results[highlight] && !results[highlight].disabled) {
              choose(results[highlight].value);
              if (!multiple)
                requestAnimationFrame(() => {
                  if (inputRef.current) focusNextEditable(inputRef.current);
                });
            } else setOpen(true);
          }
          if (event.key === ' ' && !open) {
            event.preventDefault();
            setQuery('');
            setOpen(true);
          }
        }}
      />
      {error && (
        <p id={`${id}-error`} className="field-validation-message">
          {error}
        </p>
      )}
      {open &&
        createPortal(
          <div
            id={`${id}-popup`}
            ref={popupRef}
            data-selection-popup="true"
            role="presentation"
            onMouseDown={(event) => event.preventDefault()}
            className="selection-popup"
            style={{
              position: 'fixed',
              zIndex: 100000,
              ...position,
              background: 'var(--ion-background-color, white)',
              color: 'var(--ion-text-color, black)',
            }}
          >
            {results.length === 0 && (
              <p role="status" className="px-3 py-3">
                {t('common.noData')}
              </p>
            )}
            <ul
              id={`${id}-list`}
              role="listbox"
              aria-label={label}
              aria-multiselectable={multiple || undefined}
            >
              {results.map((option, index) => (
                <li
                  key={option.value}
                  data-value={option.value}
                  id={`${id}-${index}`}
                  role="option"
                  aria-selected={
                    multiple
                      ? Array.isArray(value) && value.includes(option.value)
                      : value === option.value
                  }
                  aria-disabled={option.disabled}
                  tabIndex={-1}
                >
                  <button
                    type="button"
                    disabled={option.disabled}
                    tabIndex={-1}
                    className="selection-option"
                    style={
                      highlight === index
                        ? {
                            background: 'var(--ion-color-primary)',
                            color: 'var(--ion-color-primary-contrast)',
                          }
                        : {}
                    }
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => choose(option.value)}
                  >
                    {multiple && (
                      <input
                        type="checkbox"
                        checked={Array.isArray(value) && value.includes(option.value)}
                        readOnly
                        tabIndex={-1}
                        aria-hidden="true"
                        className="mr-2"
                      />
                    )}
                    {option.label}
                  </button>
                </li>
              ))}
            </ul>
            {onCreate && (
              <button
                type="button"
                className="selection-option font-semibold"
                onClick={() => {
                  setOpen(false);
                  onCreate();
                }}
              >
                {createLabel ?? t('common.add')}
              </button>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}
