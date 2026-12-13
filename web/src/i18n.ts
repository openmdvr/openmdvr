import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import es from './locales/es.json';
import en from './locales/en.json';

const saved = (() => {
  try { return localStorage.getItem('omd-lang') ?? 'en'; } catch { return 'en'; }
})();

i18n.use(initReactI18next).init({
  resources: {
    es: { translation: es },
    en: { translation: en },
  },
  lng: saved,
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

// Keep <html lang> in sync so screen readers and the browser's translate prompt
// see the language actually shown, not the static value in index.html.
document.documentElement.lang = i18n.language;
i18n.on('languageChanged', (lng) => {
  document.documentElement.lang = lng;
});

export default i18n;
