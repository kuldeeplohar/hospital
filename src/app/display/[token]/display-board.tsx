"use client";
import { useEffect, useState } from "react";

type Board = { clinic: string; label: string; board: { doctor: string; room: string | null; now: string[]; next: string[] }[]; at: string };

export function DisplayBoard({ token }: { token: string }) {
  const [data, setData] = useState<Board | null>(null);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const r = await fetch(`/api/display/${token}`, { cache: "no-store" });
        if (!r.ok) throw new Error(String(r.status));
        if (!stop) { setData(await r.json()); setOffline(false); }
      } catch {
        if (!stop) setOffline(true);
      }
    };
    void load();
    const id = setInterval(load, 5000);
    return () => { stop = true; clearInterval(id); };
  }, [token]);
  return (
    <main className="min-h-dvh bg-slate-950 p-6 text-white">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="text-3xl font-semibold">{data?.clinic ?? "…"}</h1>
        {offline ? <span className="rounded bg-amber-500 px-3 py-1 font-semibold text-black">Offline / ऑफ़लाइन</span> : null}
      </header>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data?.board.map((b) => (
          <section key={b.doctor} className="rounded-lg border border-slate-700 p-5">
            <h2 className="text-2xl font-semibold">{b.doctor}</h2>
            {b.room ? <p className="text-xl text-slate-300">Room / कमरा {b.room}</p> : null}
            <p className="mt-4 text-lg text-slate-300">Now / अभी</p>
            <p className="text-6xl font-bold tabular-nums text-emerald-400">{b.now.join(", ") || "—"}</p>
            <p className="mt-4 text-lg text-slate-300">Next / अगले</p>
            <p className="text-3xl font-semibold tabular-nums">{b.next.join("  ") || "—"}</p>
          </section>
        ))}
      </div>
    </main>
  );
}
