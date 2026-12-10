import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import enTranslations from './locales/en.json';
import commercialMessages from '../commercial/denialMessages.json';

const localeLoaders = {
  hi: () => import('./locales/hi.json'),
  mr: () => import('./locales/mr.json'),
  gu: () => import('./locales/gu.json'),
};

// Read language from localStorage before initialization
const savedLanguage = localStorage.getItem('i18nextLng');

export const languageReady = i18n
  .use({
    type: 'backend',
    read(
      language: string,
      namespace: string,
      done: (error: Error | null, data: object | false) => void
    ) {
      const load = localeLoaders[language as keyof typeof localeLoaders];
      if (namespace !== 'base' || !load) return done(null, {});
      load().then(
        ({ default: values }) => done(null, values),
        (error) => done(error, false)
      );
    },
  })
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: { commercial: commercialMessages.en }, base: enTranslations },
      hi: { translation: { commercial: commercialMessages.hi } },
      mr: { translation: { commercial: commercialMessages.mr } },
      gu: { translation: { commercial: commercialMessages.gu } },
    },
    // Feature-specific resources extend 'translation'; load the selected base dictionary on demand.
    ns: ['translation', 'base'],
    defaultNS: 'translation',
    fallbackNS: 'base',
    partialBundledLanguages: true,
    initAsync: false,
    supportedLngs: ['en', 'hi', 'mr', 'gu'],
    load: 'languageOnly',
    lng: savedLanguage || 'en', // Use saved language or default to 'en'
    fallbackLng: 'en',
    debug: false,
    detection: {
      order: ['localStorage', 'navigator'],
      caches: ['localStorage'],
    },
    interpolation: {
      escapeValue: false,
    },
  });

export default i18n;
