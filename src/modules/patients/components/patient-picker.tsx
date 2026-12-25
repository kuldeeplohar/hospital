"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { ActionResult } from "@/shared/action-result";
import { useI18n } from "@/shared/i18n/client";
import { Input } from "@/shared/ui/form-controls";
import { cn } from "@/shared/ui/cn";
import type { PatientListItem } from "../domain/types";

type SearchFn = (input: { q: string; limit: number }) => Promise<ActionResult<{ items: PatientListItem[]; nextCursor: string | null }>>;

/** Keyboard-first patient search: type, ↑/↓ to move, Enter to choose. */
export function PatientPicker({ search, onPick, autoFocus, inputRef }: { search: SearchFn; onPick: (p: PatientListItem) => void; autoFocus?: boolean; inputRef?: React.RefObject<HTMLInputElement | null> }) {
  const { t } = useI18n();
  const id = useId();
  const [q, setQ] = useState("");
  const [items, setItems] = useState<PatientListItem[]>([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    if (q.trim().length < 2) {
      const timer = setTimeout(() => setItems([]), 0);
      return () => clearTimeout(timer);
    }
    const mine = ++seq.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      const r = await search({ q, limit: 10 });
      if (mine !== seq.current) return;
      setLoading(false);
      setItems(r.ok ? r.data.items : []);
      setActive(0);
    }, 200);
    return () => clearTimeout(timer);
  }, [q, search]);
  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">{t("patient.search")}</label>
      <Input
        id={id}
        ref={inputRef}
        autoFocus={autoFocus}
        autoComplete="off"
        role="combobox"
        aria-expanded={items.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={items[active] ? `${id}-${items[active]!.id}` : undefined}
        placeholder={t("patient.search")}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter" && items[active]) { e.preventDefault(); onPick(items[active]!); setQ(""); setItems([]); }
          else if (e.key === "Escape") { setItems([]); }
        }}
      />
      {loading ? <p className="mt-1 text-sm text-muted-foreground" aria-live="polite">{t("common.loading")}</p> : null}
      {items.length > 0 ? (
        <ul id={`${id}-list`} role="listbox" className="absolute z-20 mt-1 max-h-80 w-full overflow-y-auto rounded-md border border-border bg-surface shadow-lg">
          {items.map((p, i) => (
            <li
              key={p.id}
              id={`${id}-${p.id}`}
              role="option"
              aria-selected={i === active}
              className={cn("flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2", i === active ? "bg-accent-soft" : "hover:bg-muted")}
              onMouseDown={(e) => { e.preventDefault(); onPick(p); setQ(""); setItems([]); }}
            >
              <span className="font-medium">{p.name}</span>
              <span className="text-sm text-muted-foreground"><span className="font-mono">{p.uhid}</span> · {p.phone ? `${p.phone.slice(0, 5)}xxxxx${p.phone.slice(-3)}` : "—"}</span>
            </li>
          ))}
        </ul>
      ) : q.trim().length >= 2 && !loading ? <p className="mt-1 text-sm text-muted-foreground">{t("reception.noResults")}</p> : null}
    </div>
  );
}
