"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/shared/i18n/client";
import { cn } from "./cn";
import { iconMap } from "./icons";

export interface NavItem {
  href: string;
  labelKey: string;
  icon: string;
}

export function AppNav({ items, mode }: { items: NavItem[]; mode: "mobile" | "desktop" }) {
  const pathname = usePathname();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const list = (
    <ul className="space-y-1">
      {items.map((item) => {
        const Icon = iconMap[item.icon];
        const active = pathname === item.href || (item.href !== "/settings" && pathname.startsWith(`${item.href}/`));
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={() => setOpen(false)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-md px-3 text-base",
                active ? "bg-accent-soft font-semibold text-accent" : "text-foreground hover:bg-muted",
              )}
            >
              {Icon ? <Icon aria-hidden className="size-5 shrink-0" /> : null}
              <span className="truncate">{t(item.labelKey)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
  if (mode === "desktop") return <nav aria-label={t("common.menu")}>{list}</nav>;
  return (
    <>
      <button
        type="button"
        className="inline-flex size-11 items-center justify-center rounded-md border border-border lg:hidden no-print"
        aria-expanded={open}
        aria-controls="mobile-nav"
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <X aria-hidden /> : <Menu aria-hidden />}
        <span className="sr-only">{t("common.menu")}</span>
      </button>
      {open ? (
        <nav id="mobile-nav" aria-label={t("common.menu")} className="fixed inset-x-0 top-16 bottom-0 z-40 overflow-y-auto bg-surface p-3 lg:hidden">
          {list}
        </nav>
      ) : null}
    </>
  );
}
