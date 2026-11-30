import i18n from 'i18next';
import {initReactI18next} from 'react-i18next';
import en from './locales/en.json';
import hi from './locales/hi.json';
import kn from './locales/kn.json';
import ml from './locales/ml.json';
import ta from './locales/ta.json';
import te from './locales/te.json';

export const supportedLanguages = [
  {code: 'en', nativeName: 'English'},
  {code: 'kn', nativeName: 'ಕನ್ನಡ'},
  {code: 'hi', nativeName: 'हिन्दी'},
  {code: 'ml', nativeName: 'മലയാളം'},
  {code: 'ta', nativeName: 'தமிழ்'},
  {code: 'te', nativeName: 'తెలుగు'},
] as const;

const languageCodes = supportedLanguages.map(({code}) => code);
const storedLanguage =
  typeof window === 'undefined'
    ? null
    : window.localStorage.getItem('cycloneSafe.language');
const initialLanguage =
  storedLanguage && languageCodes.includes(storedLanguage as (typeof languageCodes)[number])
    ? storedLanguage
    : 'en';

void i18n.use(initReactI18next).init({
  resources: {
    en: {translation: en},
    kn: {translation: kn},
    hi: {translation: hi},
    ml: {translation: ml},
    ta: {translation: ta},
    te: {translation: te},
  },
  lng: initialLanguage,
  fallbackLng: 'en',
  supportedLngs: languageCodes,
  interpolation: {escapeValue: false},
  returnNull: false,
});

const updateDocumentLanguage = (language: string) => {
  const supportedLanguage = languageCodes.includes(
    language as (typeof languageCodes)[number],
  )
    ? language
    : 'en';
  document.documentElement.lang = supportedLanguage;
  document.title = i18n.t(
    'CycloneSafe — Real-Time Disaster Safety & Emergency Management',
  );
  window.localStorage.setItem('cycloneSafe.language', supportedLanguage);
};

if (typeof document !== 'undefined') {
  updateDocumentLanguage(i18n.language);
  i18n.on('languageChanged', updateDocumentLanguage);
}

export default i18n;
