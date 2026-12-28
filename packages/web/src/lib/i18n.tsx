import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { zhExtra } from "./i18n-zh-extra";
import { zhBaseTranslations } from "./i18n-zh-base";

export type Locale = "zh-CN" | "en";

const STORAGE_KEY = "muse.locale";
export const DEFAULT_LOCALE: Locale = "zh-CN";

function readStoredLocale(): Locale {
  if (typeof window === "undefined") return DEFAULT_LOCALE;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "zh-CN") return stored;
  } catch {
    // Storage can be unavailable in hardened browser contexts.
  }
  return DEFAULT_LOCALE;
}

let currentLocale: Locale = readStoredLocale();

export const zhTranslations: Record<string, string> = {
  ...zhBaseTranslations,
  ...zhExtra,
};

export type Vars = Record<string, string | number>;
export type Translate = (text: string, vars?: Vars) => string;

export function translateText(
  locale: Locale,
  text: string,
  vars?: Vars,
): string {
  let result = locale === "zh-CN" ? (zhTranslations[text] ?? text) : text;
  if (vars) {
    for (const [key, value] of Object.entries(vars)) {
      result = result.replaceAll(`{${key}}`, String(value));
    }
  }
  return result;
}

/** Translate outside React render (helper functions, toasts). */
export function tr(text: string, vars?: Vars): string {
  return translateText(currentLocale, text, vars);
}

export function getLocale(): Locale {
  return currentLocale;
}

export function setCurrentLocale(locale: Locale): void {
  currentLocale = locale;
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (text: string, vars?: Vars) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: DEFAULT_LOCALE,
  setLocale: () => undefined,
  t: (text, vars) => translateText(DEFAULT_LOCALE, text, vars),
});

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(readStoredLocale);

  useEffect(() => {
    setCurrentLocale(locale);
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale === "zh-CN" ? "zh-CN" : "en";
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // Ignore storage failures.
    }
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setCurrentLocale(next);
    setLocaleState(next);
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t: (text, vars) => translateText(locale, text, vars),
    }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

/** Convenience for components that only need Chinese/English switching. */
export function useT(): I18nContextValue["t"] {
  return useI18n().t;
}

export function localeCode(locale: Locale = currentLocale): string {
  return locale === "zh-CN" ? "zh-CN" : "en-US";
}

export function translateError(message: string, vars?: Vars): string {
  return translateText(currentLocale, message, vars);
}
