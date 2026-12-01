'use client';

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import enUSCommon from '../locales/en-US/common.json';
import enUSAuth from '../locales/en-US/auth.json';
import viVNCommon from '../locales/vi-VN/common.json';
import viVNAuth from '../locales/vi-VN/auth.json';
import { getConsoleLanguage } from './language';

const resources = {
  'vi-VN': { common: viVNCommon, auth: viVNAuth },
  'en-US': {
    common: enUSCommon,
    auth: enUSAuth,
  },
} as const;

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    lng: getConsoleLanguage(),
    fallbackLng: 'en-US',
    supportedLngs: ['vi-VN', 'en-US'],
    defaultNS: 'common',
    ns: ['common', 'auth'],
    detection: {
      order: ['localStorage'],
      lookupLocalStorage: 'basjoo_locale',
      caches: ['localStorage'],
    },
    react: {
      useSuspense: false,
    },
    interpolation: {
      escapeValue: false,
    },
    saveMissing: false,
  });

const syncDocumentLanguage = (language: string) => {
  if (typeof document !== 'undefined') document.documentElement.lang = language;
};
syncDocumentLanguage(i18n.language);
i18n.on('languageChanged', syncDocumentLanguage);

export default i18n;
