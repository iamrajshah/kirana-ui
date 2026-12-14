import { useEffect, useState } from 'react';
import './appearance.css';
import { VISUAL_STYLES, isStyle, type VisualStyle } from './styles';
export function AppearancePicker({
  labels,
  catalogueUrl,
  shopDefault,
}: Readonly<{
  labels: Record<string, string>;
  catalogueUrl: string;
  shopDefault?: string;
}>) {
  const [style, setStyle] = useState<VisualStyle | null>(() => {
    try {
      const value = localStorage.getItem('kirana-visual-style');
      return isStyle(value) ? value : null;
    } catch {
      return null;
    }
  });
  const [available, setAvailable] = useState<readonly VisualStyle[]>(VISUAL_STYLES);
  useEffect(() => {
    document.body.dataset.visualStyle = style ?? (isStyle(shopDefault) ? shopDefault : 'bazaar');
    try {
      if (style) localStorage.setItem('kirana-visual-style', style);
      else localStorage.removeItem('kirana-visual-style');
    } catch {
      /* Preference is optional. */
    }
  }, [shopDefault, style]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3000);
    void fetch(catalogueUrl, { signal: controller.signal, credentials: 'omit' })
      .then(async (response) => {
        if (!response.ok) return;
        const body: unknown = await response.json();
        const rows = (body as { data?: { styles?: { id?: unknown }[] } })?.data?.styles;
        if (!Array.isArray(rows)) return;
        const valid = rows.map((row) => row?.id).filter(isStyle);
        if (valid.length) setAvailable(Array.from(new Set(valid)));
      })
      .catch(() => undefined)
      .finally(() => window.clearTimeout(timer));
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [catalogueUrl]);
  useEffect(() => {
    const onPreference = (event: Event) => {
      const value: unknown =
        event instanceof StorageEvent ? event.newValue : (event as CustomEvent<unknown>).detail;
      if (event instanceof StorageEvent && event.key !== 'kirana-visual-style') return;
      if (isStyle(value)) setStyle(value);
      else if (value === null) setStyle(null);
    };
    window.addEventListener('storage', onPreference);
    window.addEventListener('kirana-appearance-change', onPreference);
    return () => {
      window.removeEventListener('storage', onPreference);
      window.removeEventListener('kirana-appearance-change', onPreference);
    };
  }, []);
  const options = !style || available.includes(style) ? available : [...available, style];
  return (
    <label className="appearance-picker appearance-picker--visual">
      <span>{labels.label}</span>
      <span className="appearance-picker__control">
        <select
          value={style ?? (shopDefault ? '' : 'bazaar')}
          aria-label={labels.label}
          onChange={(event) => {
            const value = event.target.value;
            if (isStyle(value) || value === '')
              window.dispatchEvent(
                new CustomEvent('kirana-appearance-change', { detail: value || null })
              );
          }}
        >
          {shopDefault && <option value="">{labels.useShopDefault}</option>}
          {options.map((id) => (
            <option key={id} value={id}>
              {labels[id]}
            </option>
          ))}
        </select>
      </span>
    </label>
  );
}
