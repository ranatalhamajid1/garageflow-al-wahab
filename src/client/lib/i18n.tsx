import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { UI_LABELS, type UiLanguage } from '../../shared/i18n.js';
import { useAuth } from './auth.js';

interface UiLanguageContextValue {
  lang: UiLanguage;
  setLang: (lang: UiLanguage) => void;
  t: (key: string, fallback?: string) => string;
}

const STORAGE_KEY = 'gf_ui_language';
const UiLanguageContext = createContext<UiLanguageContextValue | null>(null);

export function UiLanguageProvider({ children }: { children: ReactNode }) {
  const { workshop } = useAuth();
  const [lang, setLangState] = useState<UiLanguage>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'ur' || saved === 'en') return saved;
    } catch {
      // Ignore storage access errors
    }
    return 'en';
  });

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved && workshop?.ui_language) {
        setLangState(workshop.ui_language);
      }
    } catch {
      // Ignore storage access errors
    }
  }, [workshop?.ui_language]);

  const setLang = useCallback((next: UiLanguage) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const t = useCallback(
    (key: string, fallback?: string) => UI_LABELS[lang]?.[key] ?? UI_LABELS.en[key] ?? fallback ?? key,
    [lang]
  );

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <UiLanguageContext.Provider value={value}>{children}</UiLanguageContext.Provider>;
}

export function useUiLanguage(): UiLanguageContextValue {
  const ctx = useContext(UiLanguageContext);
  if (!ctx) {
    throw new Error('useUiLanguage must be used inside UiLanguageProvider');
  }
  return ctx;
}
