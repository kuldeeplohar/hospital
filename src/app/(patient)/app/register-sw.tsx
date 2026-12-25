"use client";
import { useEffect } from "react";

/** Registers the patient app service worker (offline page only; patient data is never cached). */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/app-sw.js", { scope: "/app/", updateViaCache: "none" }).catch(() => undefined);
  }, []);
  return null;
}
