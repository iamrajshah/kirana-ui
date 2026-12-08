import i18n from '@core/i18n';
import translations from './counterTranslations.json';
for (const [language, values] of Object.entries(translations)) {
  i18n.addResourceBundle(language, 'translation', { offlineCounter: values }, true, false);
}
export default i18n;
