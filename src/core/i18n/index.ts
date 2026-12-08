import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "@locales/en.json";
import fr from "@locales/fr.json";

export const SUPPORTED_LOCALES = ["fr", "en"] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

const LOCALE_STORAGE_KEY = "nexuspm.locale";

function safeLocalStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    const ls = window.localStorage;
    if (ls && typeof ls.getItem === "function" && typeof ls.setItem === "function") {
      return ls;
    }
  } catch {
    return null;
  }
  return null;
}

function getInitialLocale(): SupportedLocale {
  const stored = safeLocalStorage()?.getItem(LOCALE_STORAGE_KEY);
  if (stored === "fr" || stored === "en") {
    return stored;
  }

  return "fr";
}

export function persistLocale(locale: SupportedLocale): void {
  safeLocalStorage()?.setItem(LOCALE_STORAGE_KEY, locale);
  if (typeof document !== "undefined") {
    document.documentElement.lang = locale;
  }
}

void i18n.use(initReactI18next).init({
  resources: {
    fr: { translation: fr },
    en: { translation: en },
  },
  lng: getInitialLocale(),
  fallbackLng: "fr",
  interpolation: {
    escapeValue: false,
  },
});

if (typeof document !== "undefined") {
  document.documentElement.lang = i18n.language || "fr";
}

export default i18n;
