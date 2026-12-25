"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/** Signs the user out after a period without any input (shared reception PCs). */
export function IdleLock({ minutes, signOut }: { minutes: number; signOut: () => Promise<void> }) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const reset = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(async () => {
        await signOut();
        router.replace("/login?locked=1");
      }, minutes * 60_000);
    };
    const events = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => {
      events.forEach((e) => window.removeEventListener(e, reset));
      if (timer.current) clearTimeout(timer.current);
    };
  }, [minutes, router, signOut]);
  return null;
}
