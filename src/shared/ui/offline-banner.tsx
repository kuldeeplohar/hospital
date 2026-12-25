"use client";
import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";
import { useI18n } from "@/shared/i18n/client";

export function OfflineBanner() {
  const { t } = useI18n();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  if (!offline) return null;
  return (
    <div role="status" className="flex items-center gap-2 bg-warning-soft px-4 py-2 text-warning no-print">
      <WifiOff aria-hidden className="size-5" />
      <span className="font-medium">{t("states.offlineTitle")}</span>
      <span className="text-sm">{t("states.offlineBody")}</span>
    </div>
  );
}
