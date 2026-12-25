"use client";
import { useState } from "react";
import { Button } from "@/shared/ui/button";
import { useRun, type RunResult } from "@/shared/ui/use-run";
import { startVideoAction } from "./video-actions";

/** Creates (or reopens) the video room; the patient gets the link on WhatsApp. */
export function VideoButton({ appointmentId }: { appointmentId: string }) {
  const { run, pending, error, t } = useRun();
  const [url, setUrl] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {url ? <a className="text-accent underline" href={url} target="_blank" rel="noopener noreferrer">{t("video.join")}</a> : (
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => startVideoAction({ appointmentId }) as Promise<RunResult>, (d) => setUrl((d as { doctorUrl: string }).doctorUrl))}>{t("video.start")}</Button>
      )}
      {error ? <span role="alert" className="text-sm text-danger">{error}</span> : null}
    </span>
  );
}
