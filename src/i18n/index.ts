import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import type { Language } from '../../shared/types'
import ar from './ar.json'
import en from './en.json'

export const RTL_LANGUAGES: Language[] = ['ar']

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    ar: { translation: ar },
  },
  lng: 'en',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
})

/**
 * Language and direction are driven from settings, and `dir` is set on <html> so
 * every CSS logical property in glass.css mirrors without per-component work.
 */
export function applyLanguage(language: Language): void {
  void i18n.changeLanguage(language)
  const dir = RTL_LANGUAGES.includes(language) ? 'rtl' : 'ltr'
  document.documentElement.setAttribute('dir', dir)
  document.documentElement.setAttribute('lang', language)
}

export default i18n
