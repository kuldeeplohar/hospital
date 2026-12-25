"use client";
import { useState } from "react";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/display";
import { Field, Input } from "@/shared/ui/form-controls";

const MESSAGES: Record<string, string> = {
  WRONG_DOB: "Date of birth does not match. / जन्म तारीख मेल नहीं खाती।",
  LOCKED: "Too many wrong tries. Please contact the clinic. / बहुत ज़्यादा गलत कोशिशें। क्लिनिक से संपर्क करें।",
  EXPIRED: "This link has expired. Please ask the clinic for a new one. / यह लिंक पुराना हो गया। क्लिनिक से नया लिंक माँगें।",
  NOT_FOUND: "Link not found. / लिंक नहीं मिला।",
  RATE_LIMITED: "Please wait a few minutes. / कुछ मिनट रुकें।",
};

export function DocLinkForm({ token }: { token: string }) {
  const [dob, setDob] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <form className="mt-4 space-y-3" onSubmit={async (e) => {
      e.preventDefault();
      setPending(true);
      setError(null);
      try {
        const r = await fetch(`/api/r/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dob }) });
        if (!r.ok) {
          const j = (await r.json().catch(() => ({}))) as { error?: string };
          setError(MESSAGES[j.error ?? ""] ?? MESSAGES.NOT_FOUND!);
          return;
        }
        const blob = await r.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "document.pdf";
        a.click();
        URL.revokeObjectURL(url);
      } finally {
        setPending(false);
      }
    }}>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Field id="dob" label="Date of birth / जन्म तारीख" required><Input id="dob" type="date" value={dob} onChange={(e) => setDob(e.target.value)} /></Field>
      <Button type="submit" className="w-full" disabled={pending || !dob}>Open / खोलें</Button>
    </form>
  );
}
