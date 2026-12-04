import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext.tsx';

export type SupportedLanguage = 'English' | 'Urdu';
export type SupportedCurrency = 'USD' | 'EUR' | 'GBP' | 'PKR';

const TRANSLATIONS: Record<SupportedLanguage, Record<string, string>> = {
  English: {
    'nav.student_dashboard': 'Dashboard',
    'nav.student_documents': 'My Documents',
    'nav.student_assistant': 'AI Study Assistant',
    'nav.student_notes': 'Notes Generator',
    'nav.student_quiz': 'Quiz Generator',
    'nav.student_flashcards': 'Flashcards',
    'nav.student_planner': 'Study Planner',
    'nav.student_analytics': 'Performance Analytics',
    'nav.student_adaptive': 'Adaptive Learning',
    'nav.student_community': 'Learning Community',
    'nav.student_profile': 'Profile & Settings',
    'nav.teacher_dashboard': 'Teacher Dashboard',
    'nav.teacher_courses': 'My Courses',
    'nav.teacher_uploads': 'Lecture Uploads',
    'nav.teacher_assignments': 'Assignments & Grading',
    'nav.teacher_students': 'Student Performance',
    'nav.admin_dashboard': 'Admin Dashboard',
    'nav.admin_users': 'User Management',
    'nav.admin_courses': 'Course Management',
    'nav.admin_organizations': 'Organizations & Cohorts',
    'nav.admin_moderation': 'Content Moderation',
    'nav.admin_tickets': 'Support Tickets',
    'nav.admin_subscriptions': 'Subscriptions & Billing',
    'nav.admin_monitoring': 'System Monitoring',
    'role.student': 'Student Portal',
    'role.teacher': 'Teacher Portal',
    'role.admin': 'Admin Console',
    'header.search_placeholder': 'Search docs, notes, quizzes, cards...',
    'header.back': 'Back',
    'header.sign_out': 'Sign Out',
    'header.light_mode': 'Light Mode',
    'header.dark_mode': 'Dark Mode',
    'common.no_results': 'No matching learning assets found.',
    'common.cancel': 'Cancel',
    'common.confirm': 'Confirm',
  },
  Urdu: {
    'nav.student_dashboard': 'ڈیش بورڈ',
    'nav.student_documents': 'میری دستاویزات',
    'nav.student_assistant': 'اے آئی اسٹڈی اسسٹنٹ',
    'nav.student_notes': 'نوٹس جنریٹر',
    'nav.student_quiz': 'کوئز جنریٹر',
    'nav.student_flashcards': 'فلیش کارڈز',
    'nav.student_planner': 'اسٹڈی پلانر',
    'nav.student_analytics': 'کارکردگی تجزیہ',
    'nav.student_adaptive': 'اڈاپٹیو لرننگ',
    'nav.student_community': 'لرننگ کمیونٹی',
    'nav.student_profile': 'پروفائل اور سیٹنگز',
    'nav.teacher_dashboard': 'ٹیچر ڈیش بورڈ',
    'nav.teacher_courses': 'میرے کورسز',
    'nav.teacher_uploads': 'لیکچر اپ لوڈز',
    'nav.teacher_assignments': 'اسائنمنٹس اور گریڈنگ',
    'nav.teacher_students': 'طلبہ کی کارکردگی',
    'nav.admin_dashboard': 'ایڈمن ڈیش بورڈ',
    'nav.admin_users': 'صارفین کا انتظام',
    'nav.admin_courses': 'کورسز کا انتظام',
    'nav.admin_organizations': 'ادارے اور کلاس رومز',
    'nav.admin_moderation': 'مواد کی نگرانی',
    'nav.admin_tickets': 'سپورٹ ٹکٹس',
    'nav.admin_subscriptions': 'سبسکرپشن اور بلنگ',
    'nav.admin_monitoring': 'سسٹم مانیٹرنگ',
    'role.student': 'اسٹوڈنٹ پورٹل',
    'role.teacher': 'ٹیچر پورٹل',
    'role.admin': 'ایڈمن کنسول',
    'header.search_placeholder': 'دستاویزات، نوٹس، کوئز تلاش کریں...',
    'header.back': 'واپس',
    'header.sign_out': 'سائن آؤٹ',
    'header.light_mode': 'لائٹ موڈ',
    'header.dark_mode': 'ڈارک موڈ',
    'common.no_results': 'کوئی مماثل تعلیمی مواد نہیں ملا۔',
    'common.cancel': 'منسوخ کریں',
    'common.confirm': 'تصدیق کریں',
  },
};

const CURRENCY_CONFIG: Record<SupportedCurrency, { symbol: string; rateFromUsd: number; decimals: number }> = {
  USD: { symbol: '$', rateFromUsd: 1, decimals: 2 },
  EUR: { symbol: '€', rateFromUsd: 0.92, decimals: 2 },
  GBP: { symbol: '£', rateFromUsd: 0.79, decimals: 2 },
  PKR: { symbol: 'Rs ', rateFromUsd: 278, decimals: 0 },
};

interface I18nContextValue {
  language: SupportedLanguage;
  dir: 'ltr' | 'rtl';
  timezone: string;
  currency: SupportedCurrency;
  setLanguage: (lang: SupportedLanguage, persist?: boolean) => Promise<void>;
  setTimezone: (tz: string) => void;
  setCurrency: (curr: SupportedCurrency) => void;
  t: (key: string, fallback?: string) => string;
  formatDateTime: (isoDate: string) => string;
  formatPriceFromUsdCents: (usdCents: number, overrideCurrency?: SupportedCurrency) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const { user, profile, apiFetch, refreshMe } = useAuth();
  const [language, setLanguageState] = useState<SupportedLanguage>('English');
  const [timezone, setTimezoneState] = useState<string>('UTC');
  const [currency, setCurrencyState] = useState<SupportedCurrency>('USD');

  useEffect(() => {
    if (profile?.preferred_language === 'Urdu') {
      setLanguageState('Urdu');
    } else if (profile?.preferred_language === 'English') {
      setLanguageState('English');
    }
    if (profile?.timezone) {
      setTimezoneState(profile.timezone);
    }
    if (profile?.currency && ['USD', 'EUR', 'GBP', 'PKR'].includes(profile.currency)) {
      setCurrencyState(profile.currency as SupportedCurrency);
    }
  }, [profile?.preferred_language, profile?.timezone, profile?.currency]);

  useEffect(() => {
    const isRtl = language === 'Urdu';
    document.documentElement.dir = isRtl ? 'rtl' : 'ltr';
    document.documentElement.lang = isRtl ? 'ur' : 'en';
  }, [language]);

  const setLanguage = useCallback(
    async (lang: SupportedLanguage, persist = true) => {
      setLanguageState(lang);
      if (persist && user) {
        await apiFetch('/api/profile', {
          method: 'PUT',
          body: JSON.stringify({ preferredLanguage: lang }),
        })
          .then(() => refreshMe())
          .catch(() => {});
      }
    },
    [user, apiFetch, refreshMe]
  );

  const setTimezone = useCallback((tz: string) => {
    setTimezoneState(tz || 'UTC');
  }, []);

  const setCurrency = useCallback((curr: SupportedCurrency) => {
    setCurrencyState(curr);
  }, []);

  const t = useCallback(
    (key: string, fallback?: string): string => {
      return TRANSLATIONS[language][key] || TRANSLATIONS.English[key] || fallback || key;
    },
    [language]
  );

  const formatDateTime = useCallback(
    (isoDate: string): string => {
      if (!isoDate) return '';
      try {
        const dt = new Date(isoDate.includes('T') || isoDate.endsWith('Z') ? isoDate : `${isoDate.replace(' ', 'T')}Z`);
        if (Number.isNaN(dt.getTime())) return isoDate.slice(0, 16);
        return new Intl.DateTimeFormat(language === 'Urdu' ? 'ur-PK' : 'en-US', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: timezone || 'UTC',
        }).format(dt);
      } catch {
        return isoDate.slice(0, 16);
      }
    },
    [language, timezone]
  );

  const formatPriceFromUsdCents = useCallback(
    (usdCents: number, overrideCurrency?: SupportedCurrency): string => {
      const target = overrideCurrency || currency;
      const cfg = CURRENCY_CONFIG[target] || CURRENCY_CONFIG.USD;
      const usdVal = usdCents / 100;
      const converted = usdVal * cfg.rateFromUsd;
      if (usdCents === 0) return `${cfg.symbol}0`;
      return `${cfg.symbol}${converted.toLocaleString('en-US', {
        minimumFractionDigits: cfg.decimals,
        maximumFractionDigits: cfg.decimals,
      })}`;
    },
    [currency]
  );

  return (
    <I18nContext.Provider
      value={{
        language,
        dir: language === 'Urdu' ? 'rtl' : 'ltr',
        timezone,
        currency,
        setLanguage,
        setTimezone,
        setCurrency,
        t,
        formatDateTime,
        formatPriceFromUsdCents,
      }}
    >
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
