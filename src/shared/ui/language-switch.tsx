"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { setLocaleAction } from "@/shared/i18n/actions";
import { useI18n } from "@/shared/i18n/client";

export function LanguageSwitch() {
  const { locale, t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <label className="inline-flex items-center gap-2 text-sm">
      <span className="sr-only">{t("common.language")}</span>
      <select
        className="min-h-11 rounded-md border border-input bg-surface px-2"
        value={locale}
        disabled={pending}
        onChange={(e) => start(async () => { await setLocaleAction(e.target.value); router.refresh(); })}
      >
        <option value="en">English</option>
        <option value="hi">हिन्दी</option>
      </select>
    </label>
  );
}
