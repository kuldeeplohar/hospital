"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/form-controls";
import { clearTestAction, sendTestMessageAction, testMessagesAction } from "./actions";

type Msg = { id: string; direction: string; body: Record<string, unknown>; at: string };

/** Phone-style test screen for the mock provider. Use invented numbers only. */
export function TestPhone() {
  const { t } = useI18n();
  const [phone, setPhone] = useState("9000000101");
  const [text, setText] = useState("");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const r = await testMessagesAction({ phone });
    if (r.ok) setMessages(r.data as Msg[]);
  }, [phone]);

  useEffect(() => {
    const id = setTimeout(() => void load(), 0);
    return () => clearTimeout(id);
  }, [load]);
  useEffect(() => {
    // Block body: newer browsers return a Promise from scrollIntoView, which React would call as a clean-up.
    void end.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  const send = (value: string, optionId?: string) =>
    start(async () => {
      setError(null);
      const r = await sendTestMessageAction({ phone, text: value, optionId });
      if (!r.ok) setError(t(r.error.fieldErrors?.phone?.[0] ?? r.error.message, r.error.params));
      setText("");
      await load();
    });

  return (
    <div className="mx-auto w-full max-w-sm overflow-hidden rounded-[2rem] border-8 border-slate-800 bg-slate-800">
      <div className="flex items-center gap-2 bg-emerald-800 px-3 py-2 text-white">
        <label className="sr-only" htmlFor="tp-phone">{t("common.phone")}</label>
        <Input id="tp-phone" value={phone} onChange={(e) => setPhone(e.target.value)} className="min-h-9 border-0 bg-emerald-900 text-white" />
        <Button size="sm" variant="ghost" className="text-white hover:bg-emerald-700" onClick={() => start(async () => { await clearTestAction({ phone }); await load(); })}>{t("wa.clear")}</Button>
      </div>
      <div className="h-[28rem] space-y-2 overflow-y-auto bg-[#ece5dd] p-3" aria-live="polite">
        {messages.map((m) => {
          const b = m.body as { text?: string; options?: { id: string; title: string }[]; template?: string; variables?: string[]; type?: string };
          const out = m.direction === "OUT";
          return (
            <div key={m.id} className={out ? "mr-8" : "ml-8 text-right"}>
              <div className={`inline-block whitespace-pre-wrap rounded-lg px-3 py-2 text-left text-sm text-black shadow ${out ? "bg-white" : "bg-[#dcf8c6]"}`}>
                {b.text ?? (b.template ? `[${b.template}] ${(b.variables ?? []).join(" | ")}` : "")}
              </div>
              {out && b.options?.length ? (
                <div className="mt-1 flex flex-col gap-1">
                  {b.options.map((o) => (
                    <button key={o.id} type="button" disabled={pending} onClick={() => send(o.title, o.id)} className="min-h-11 rounded-lg bg-white px-3 text-sm font-medium text-emerald-800 shadow hover:bg-emerald-50">{o.title}</button>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
        <div ref={end} />
      </div>
      {error ? <p role="alert" className="bg-white px-3 py-1 text-sm text-danger">{error}</p> : null}
      <form className="flex gap-2 bg-slate-100 p-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send(text); }}>
        <label className="sr-only" htmlFor="tp-text">{t("wa.message")}</label>
        <Input id="tp-text" value={text} placeholder={t("wa.typeHint")} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" disabled={pending}>{t("common.submit")}</Button>
      </form>
    </div>
  );
}
