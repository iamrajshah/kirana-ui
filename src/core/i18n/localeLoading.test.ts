import { afterEach, expect, it } from 'vitest';
import i18n, { languageReady } from './index';
import en from './locales/en.json';

afterEach(() => i18n.changeLanguage('en').then(() => undefined));

it('loads the selected dictionary alongside route-specific translations', async () => {
  await languageReady;
  i18n.addResourceBundle('gu', 'translation', { counterProbe: 'કાઉન્ટર' });
  await i18n.changeLanguage('gu');
  const gu = (await import('./locales/gu.json')).default;
  expect(i18n.t('common.save')).toBe(gu.common.save);
  expect(i18n.t('counterProbe')).toBe('કાઉન્ટર');
  await i18n.changeLanguage('en');
  expect(i18n.t('common.save')).toBe(en.common.save);
});
