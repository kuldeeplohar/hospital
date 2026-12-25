import { AlertTriangle } from "lucide-react";
import type { Allergy } from "../domain/types";

/** Allergies are shown clearly on prescription, pharmacy and nursing screens. */
export function AllergyBanner({ allergies, title, emptyText }: { allergies: Allergy[]; title: string; emptyText: string }) {
  if (!allergies.length) return <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">{emptyText}</p>;
  return (
    <div role="alert" className="flex items-start gap-2 rounded-md border-2 border-danger bg-danger-soft px-3 py-2 text-danger">
      <AlertTriangle aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div>
        <p className="font-semibold">{title}</p>
        <ul className="flex flex-wrap gap-x-4 text-sm font-medium">
          {allergies.map((a) => (
            <li key={a.id}>{a.allergen}{a.reaction ? ` — ${a.reaction}` : ""} ({a.severity})</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
