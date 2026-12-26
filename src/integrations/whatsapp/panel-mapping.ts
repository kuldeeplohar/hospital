import { z } from "zod";
import type { ProviderTemplate } from "./provider";
import { TEMPLATES, type TemplateKey } from "./templates";

/**
 * Which approved panel template carries each of our messages, per language,
 * and which of our variables fill its {{1}}, {{2}} ... placeholders in order.
 * A panel template may use fewer variables than ours (for example a login
 * code template that only has {{1}} = code), or repeat one.
 */
export const panelMappingSchema = z.strictObject({
  templateId: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_.:-]+$/),
  name: z.string().trim().max(200),
  params: z.array(z.string().max(40)).max(10),
});
export type PanelMapping = z.output<typeof panelMappingSchema>;

export const panelTemplateMapSchema = z.record(
  z.string().max(60),
  z.strictObject({ en: panelMappingSchema.optional(), hi: panelMappingSchema.optional() }),
);
export type PanelTemplateMap = z.output<typeof panelTemplateMapSchema>;

export type SendPlan = { ok: true; templateId: string; bodyParams: string[] } | { ok: false; errorCode: "TEMPLATE_NOT_MAPPED" | "TEMPLATE_VARIABLES_MISSING" };

/** WhatsApp rejects new lines, tabs and long runs of spaces inside template values. */
export function cleanParam(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 1000);
}

/** Picks the mapped template (falls back to the other language) and builds its values. */
export function panelSendPlan(map: PanelTemplateMap, key: string, language: "en" | "hi", variables: string[]): SendPlan {
  const entry = map[key];
  const mapping = entry?.[language] ?? entry?.[language === "hi" ? "en" : "hi"];
  const names = (TEMPLATES as Record<string, { variables: readonly string[] }>)[key]?.variables;
  if (!mapping || !names) return { ok: false, errorCode: "TEMPLATE_NOT_MAPPED" };
  const bodyParams: string[] = [];
  for (const p of mapping.params) {
    const idx = names.indexOf(p);
    const value = idx >= 0 ? variables[idx] : undefined;
    if (value === undefined || !cleanParam(value)) return { ok: false, errorCode: "TEMPLATE_VARIABLES_MISSING" };
    bodyParams.push(cleanParam(value));
  }
  return { ok: true, templateId: mapping.templateId, bodyParams };
}

/** Problems with one mapping before it is saved. Returns i18n keys. */
export function mappingProblems(key: string, mapping: PanelMapping, template: ProviderTemplate | undefined): string[] {
  const names = (TEMPLATES as Record<string, { variables: readonly string[] }>)[key]?.variables;
  if (!names) return ["v.whatsapp.templateUnknown"];
  const problems: string[] = [];
  if (!template) problems.push("v.whatsapp.panelTemplateMissing");
  if (mapping.params.some((p) => !names.includes(p))) problems.push("v.whatsapp.paramUnknown");
  if (template && template.hasCards) problems.push("v.whatsapp.cardsUnsupported");
  if (template && mapping.params.length !== template.placeholders) problems.push("v.whatsapp.paramCount");
  return problems;
}

/** Our message keys that have a template in at least one language. */
export function mappedKeys(map: PanelTemplateMap): TemplateKey[] {
  return (Object.keys(TEMPLATES) as TemplateKey[]).filter((k) => map[k]?.en || map[k]?.hi);
}
