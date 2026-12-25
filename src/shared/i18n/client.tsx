"use client";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { createT, type Locale, type TFunction } from "./core";

const I18nContext = createContext<{ locale: Locale; t: TFunction }>({ locale: "en", t: createT("en") });

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const value = useMemo(() => ({ locale, t: createT(locale) }), [locale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
