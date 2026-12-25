import en from "./en.json";
import hi from "./hi.json";

export type Locale = "en" | "hi";
export const LOCALES: Locale[] = ["en", "hi"];
export const LOCALE_COOKIE = "setu_locale";
export type Messages = typeof en;

export const dictionaries: Record<Locale, Messages> = { en, hi: hi as Messages };

export function isLocale(v: unknown): v is Locale {
  return v === "en" || v === "hi";
}

function lookup(messages: unknown, key: string): string | undefined {
  let node: unknown = messages;
  for (const part of key.split(".")) {
    if (node && typeof node === "object" && part in node) node = (node as Record<string, unknown>)[part];
    else return undefined;
  }
  if (typeof node === "string") return node;
  if (node && typeof node === "object" && typeof (node as Record<string, unknown>)._ === "string") return (node as Record<string, string>)._;
  return undefined;
}

export type TFunction = (key: string, params?: Record<string, string | number>) => string;

export function createT(locale: Locale): TFunction {
  return (key, params) => {
    const raw = lookup(dictionaries[locale], key) ?? lookup(dictionaries.en, key) ?? key;
    if (!params) return raw;
    return raw.replace(/\{(\w+)\}/g, (_m, name: string) => (params[name] !== undefined ? String(params[name]) : `{${name}}`));
  };
}
