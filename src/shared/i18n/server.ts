import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { createT, isLocale, LOCALE_COOKIE, type Locale } from "./core";

export const getLocale = cache(async (): Promise<Locale> => {
  const c = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(c) ? c : "en";
});

export async function getT() {
  const locale = await getLocale();
  return { t: createT(locale), locale };
}
