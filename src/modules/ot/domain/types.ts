/** Surgical safety checklist. Item wording lives in translations (ot.check.<item>); the hospital can review it. */
export const CHECKLIST = {
  signIn: ["identityConfirmed", "siteMarked", "consentChecked", "anaesthesiaCheck", "allergyChecked", "airwayRisk", "bloodLossRisk"],
  timeOut: ["teamIntroduced", "procedureConfirmed", "antibioticGiven", "imagingReady"],
  signOut: ["procedureRecorded", "countsCorrect", "specimenLabelled", "equipmentIssues"],
} as const;
export type ChecklistPhase = keyof typeof CHECKLIST;
export const CHECKLIST_PHASES = Object.keys(CHECKLIST) as ChecklistPhase[];

export interface ChecklistPhaseState { items: Record<string, boolean>; by: string; at: string }
export type ChecklistState = Partial<Record<ChecklistPhase, ChecklistPhaseState>>;

export function phaseComplete(state: ChecklistState, phase: ChecklistPhase): boolean {
  const s = state[phase];
  return !!s && CHECKLIST[phase].every((item) => s.items[item] === true);
}

/** Required before the first incision: sign-in and time-out. */
export function readyToStart(state: ChecklistState): boolean {
  return phaseComplete(state, "signIn") && phaseComplete(state, "timeOut");
}

/** Parse the stored JSON defensively; unknown keys are dropped. */
export function parseChecklist(raw: unknown): ChecklistState {
  const out: ChecklistState = {};
  if (!raw || typeof raw !== "object") return out;
  for (const phase of CHECKLIST_PHASES) {
    const v = (raw as Record<string, unknown>)[phase] as { items?: unknown; by?: unknown; at?: unknown } | undefined;
    if (!v || typeof v !== "object" || typeof v.by !== "string" || typeof v.at !== "string" || !v.items || typeof v.items !== "object") continue;
    const items: Record<string, boolean> = {};
    for (const item of CHECKLIST[phase]) items[item] = (v.items as Record<string, unknown>)[item] === true;
    out[phase] = { items, by: v.by, at: v.at };
  }
  return out;
}
