/**
 * The single typed module registry: key, number, name, dependencies,
 * permissions, menu items, routes and jobs. Module checks in the menu, pages,
 * API, services and worker all read from here.
 */

export const CLIENT_TYPES = ["SMALL_CLINIC", "LARGE_CLINIC", "HOSPITAL"] as const;
export type ClientType = (typeof CLIENT_TYPES)[number];

export interface MenuItem {
  href: string;
  labelKey: string;
  icon: string;
  permission: string;
}

export interface ModuleDef {
  key: string;
  number: number;
  nameKey: string;
  dependsOn: readonly string[];
  permissions: readonly string[];
  menu: readonly MenuItem[];
  /** Route prefixes (under the clinic area) that belong to this module. */
  routes: readonly string[];
  /** pg-boss job names owned by this module. Jobs stop when the module is off. */
  jobs: readonly string[];
  alwaysOn?: boolean;
  optIn?: boolean;
}

const defs = [
  {
    key: "auth", number: 1, nameKey: "modules.auth", dependsOn: [], alwaysOn: true,
    permissions: ["staff.view", "staff.manage", "role.manage", "settings.view", "settings.manage", "audit.view", "session.manage"],
    menu: [
      { href: "/settings/staff", labelKey: "menu.staff", icon: "Users", permission: "staff.view" },
      { href: "/settings/roles", labelKey: "menu.roles", icon: "ShieldCheck", permission: "role.manage" },
    ],
    routes: ["/settings/staff", "/settings/roles", "/account"], jobs: [],
  },
  {
    key: "patients", number: 2, nameKey: "modules.patients", dependsOn: ["auth"],
    permissions: ["patient.view", "patient.create", "patient.update", "patient.merge", "patient.documents", "patient.clinical.view", "patient.export"],
    menu: [{ href: "/patients", labelKey: "menu.patients", icon: "UserRound", permission: "patient.view" }],
    routes: ["/patients"], jobs: [],
  },
  {
    key: "appointments", number: 3, nameKey: "modules.appointments", dependsOn: ["patients", "schedule"],
    permissions: ["appointment.view", "appointment.create", "appointment.update", "appointment.cancel"],
    menu: [{ href: "/appointments", labelKey: "menu.appointments", icon: "CalendarDays", permission: "appointment.view" }],
    routes: ["/appointments"], jobs: ["appointments.expire-holds", "appointments.mark-no-show"],
  },
  {
    key: "schedule", number: 4, nameKey: "modules.schedule", dependsOn: ["auth"],
    permissions: ["schedule.view", "schedule.manage", "doctor.manage"],
    menu: [{ href: "/doctors", labelKey: "menu.doctors", icon: "Stethoscope", permission: "schedule.view" }],
    routes: ["/doctors"], jobs: [],
  },
  {
    key: "opd", number: 5, nameKey: "modules.opd", dependsOn: ["patients", "schedule"],
    permissions: ["opd.view", "opd.token.create", "opd.queue.manage", "vitals.record", "display.manage"],
    menu: [
      { href: "/reception", labelKey: "menu.reception", icon: "LayoutDashboard", permission: "opd.token.create" },
      { href: "/opd", labelKey: "menu.opd", icon: "ListOrdered", permission: "opd.view" },
    ],
    routes: ["/reception", "/opd"], jobs: [],
  },
  {
    key: "prescriptions", number: 6, nameKey: "modules.prescriptions", dependsOn: ["opd"],
    permissions: ["prescription.view", "prescription.write", "prescription.sign", "prescription.amend", "certificate.issue", "template.manage"],
    menu: [{ href: "/consult", labelKey: "menu.consult", icon: "FileText", permission: "prescription.write" }],
    routes: ["/consult"], jobs: [],
  },
  {
    key: "billing", number: 7, nameKey: "modules.billing", dependsOn: ["patients"],
    permissions: ["invoice.view", "invoice.create", "invoice.finalize", "invoice.discount", "invoice.credit", "payment.collect", "invoice.refund", "cash.close", "service.manage", "tax.manage"],
    menu: [
      { href: "/billing", labelKey: "menu.billing", icon: "Receipt", permission: "invoice.view" },
      { href: "/billing/cash-closing", labelKey: "menu.cashClosing", icon: "Wallet", permission: "cash.close" },
    ],
    routes: ["/billing"], jobs: [],
  },
  {
    key: "whatsapp", number: 8, nameKey: "modules.whatsapp", dependsOn: ["appointments"],
    permissions: ["whatsapp.view", "whatsapp.manage", "whatsapp.takeover"],
    menu: [{ href: "/whatsapp", labelKey: "menu.whatsapp", icon: "MessageCircle", permission: "whatsapp.view" }],
    routes: ["/whatsapp"], jobs: ["whatsapp.process-inbound", "whatsapp.relay-outbox", "whatsapp.campaigns", "whatsapp.reminders", "whatsapp.follow-ups"],
  },
  {
    key: "website", number: 9, nameKey: "modules.website", dependsOn: ["schedule"],
    permissions: ["website.manage"],
    menu: [{ href: "/settings/website", labelKey: "menu.website", icon: "Globe", permission: "website.manage" }],
    routes: ["/settings/website"], jobs: [],
  },
  {
    key: "reports", number: 10, nameKey: "modules.reports", dependsOn: ["auth"],
    permissions: ["report.view", "report.financial"],
    menu: [
      { href: "/dashboard", labelKey: "menu.dashboard", icon: "Gauge", permission: "report.view" },
      { href: "/reports", labelKey: "menu.reports", icon: "BarChart3", permission: "report.view" },
    ],
    routes: ["/dashboard", "/reports"], jobs: [],
  },
  {
    key: "pharmacy", number: 11, nameKey: "modules.pharmacy", dependsOn: ["patients", "billing"],
    permissions: ["pharmacy.view", "pharmacy.sell", "pharmacy.purchase", "pharmacy.stock.adjust", "pharmacy.return", "supplier.manage"],
    menu: [{ href: "/pharmacy", labelKey: "menu.pharmacy", icon: "Pill", permission: "pharmacy.view" }],
    routes: ["/pharmacy"], jobs: [],
  },
  {
    key: "lab", number: 12, nameKey: "modules.lab", dependsOn: ["patients", "billing"],
    permissions: ["lab.view", "lab.order", "lab.sample", "lab.result", "lab.approve", "lab.catalogue"],
    menu: [{ href: "/lab", labelKey: "menu.lab", icon: "FlaskConical", permission: "lab.view" }],
    routes: ["/lab"], jobs: [],
  },
  {
    key: "radiology", number: 13, nameKey: "modules.radiology", dependsOn: ["patients"],
    permissions: ["radiology.view", "radiology.order", "radiology.upload", "radiology.report"],
    menu: [{ href: "/radiology", labelKey: "menu.radiology", icon: "ScanLine", permission: "radiology.view" }],
    routes: ["/radiology"], jobs: [],
  },
  {
    key: "staff", number: 14, nameKey: "modules.staff", dependsOn: ["auth"],
    permissions: ["hr.view", "hr.attendance", "hr.salary", "hr.commission"],
    menu: [{ href: "/hr", labelKey: "menu.hr", icon: "BadgeCheck", permission: "hr.view" }],
    routes: ["/hr"], jobs: [],
  },
  {
    key: "accounts", number: 15, nameKey: "modules.accounts", dependsOn: ["billing"],
    permissions: ["accounts.view", "expense.manage", "vendor.pay"],
    menu: [{ href: "/accounts", labelKey: "menu.accounts", icon: "Landmark", permission: "accounts.view" }],
    routes: ["/accounts"], jobs: [],
  },
  {
    key: "leads", number: 16, nameKey: "modules.leads", dependsOn: ["patients"],
    permissions: ["lead.view", "lead.manage", "package.manage", "review.request"],
    menu: [{ href: "/leads", labelKey: "menu.leads", icon: "Megaphone", permission: "lead.view" }],
    routes: ["/leads"], jobs: ["leads.review-requests"],
  },
  {
    key: "ipd", number: 17, nameKey: "modules.ipd", dependsOn: ["patients", "billing"],
    permissions: ["ipd.view", "ipd.admit", "ipd.transfer", "ipd.discharge", "bed.manage"],
    menu: [{ href: "/ipd", labelKey: "menu.ipd", icon: "BedDouble", permission: "ipd.view" }],
    routes: ["/ipd"], jobs: ["ipd.daily-charges"],
  },
  {
    key: "nursing", number: 18, nameKey: "modules.nursing", dependsOn: ["ipd"],
    permissions: ["nursing.view", "nursing.chart", "nursing.mar", "nursing.handover"],
    menu: [{ href: "/nursing", labelKey: "menu.nursing", icon: "HeartPulse", permission: "nursing.view" }],
    routes: ["/nursing"], jobs: [],
  },
  {
    key: "emergency", number: 19, nameKey: "modules.emergency", dependsOn: ["patients"],
    permissions: ["emergency.view", "emergency.triage", "emergency.mlc", "icu.chart"],
    menu: [{ href: "/emergency", labelKey: "menu.emergency", icon: "Siren", permission: "emergency.view" }],
    routes: ["/emergency"], jobs: [],
  },
  {
    key: "ot", number: 20, nameKey: "modules.ot", dependsOn: ["patients"],
    permissions: ["ot.view", "ot.schedule", "ot.notes", "ot.emergency-override"],
    menu: [{ href: "/ot", labelKey: "menu.ot", icon: "Scissors", permission: "ot.view" }],
    routes: ["/ot"], jobs: [],
  },
  {
    key: "insurance", number: 21, nameKey: "modules.insurance", dependsOn: ["billing"],
    permissions: ["insurance.view", "insurance.manage", "claim.manage"],
    menu: [{ href: "/insurance", labelKey: "menu.insurance", icon: "ShieldPlus", permission: "insurance.view" }],
    routes: ["/insurance"], jobs: [],
  },
  {
    key: "store", number: 22, nameKey: "modules.store", dependsOn: ["auth"],
    permissions: ["store.view", "store.manage", "bloodbank.manage", "ambulance.manage", "diet.manage", "equipment.manage"],
    menu: [{ href: "/store", labelKey: "menu.store", icon: "Warehouse", permission: "store.view" }],
    routes: ["/store"], jobs: ["store.equipment-service-due"],
  },
  {
    key: "extensions", number: 23, nameKey: "modules.extensions", dependsOn: ["auth"], optIn: true,
    permissions: ["branch.manage", "video.consult", "abdm.manage"],
    menu: [
      { href: "/settings/branches", labelKey: "menu.branches", icon: "Building2", permission: "branch.manage" },
      { href: "/settings/abdm", labelKey: "menu.abdm", icon: "BadgeCheck", permission: "abdm.manage" },
    ],
    routes: ["/settings/branches", "/settings/abdm", "/video"], jobs: [],
  },
  {
    key: "platform", number: 24, nameKey: "modules.platform", dependsOn: [], alwaysOn: true,
    permissions: ["data.export", "consent.manage", "data.request", "import.run", "support.approve"],
    menu: [
      { href: "/settings", labelKey: "menu.settings", icon: "Settings", permission: "settings.view" },
      { href: "/settings/audit", labelKey: "menu.audit", icon: "ScrollText", permission: "audit.view" },
    ],
    routes: ["/settings"], jobs: ["platform.cleanup"],
  },
] as const satisfies readonly ModuleDef[];

export type ModuleKey = (typeof defs)[number]["key"];
export type Permission = (typeof defs)[number]["permissions"][number];

export const MODULES: readonly ModuleDef[] = defs;
export const MODULE_KEYS = defs.map((d) => d.key) as ModuleKey[];
export const ALL_PERMISSIONS = defs.flatMap((d) => d.permissions) as Permission[];

export function getModule(key: string): ModuleDef | undefined {
  return MODULES.find((m) => m.key === key);
}

export function moduleOfPermission(permission: string): ModuleKey | undefined {
  return defs.find((d) => (d.permissions as readonly string[]).includes(permission))?.key;
}

export function moduleOfJob(job: string): ModuleKey | undefined {
  return defs.find((d) => (d.jobs as readonly string[]).includes(job))?.key;
}

export function moduleOfRoute(pathname: string): ModuleKey | undefined {
  let best: { key: ModuleKey; len: number } | undefined;
  for (const d of defs) {
    for (const r of d.routes as readonly string[]) {
      if ((pathname === r || pathname.startsWith(`${r}/`)) && (!best || r.length > best.len)) best = { key: d.key, len: r.length };
    }
  }
  return best?.key;
}

const byNumber = (from: number, to: number) => defs.filter((d) => d.number >= from && d.number <= to).map((d) => d.key);

export function defaultModulesFor(type: ClientType): ModuleKey[] {
  const base = type === "SMALL_CLINIC" ? byNumber(1, 10) : type === "LARGE_CLINIC" ? byNumber(1, 16) : byNumber(1, 22);
  return [...new Set([...base, "platform" as const])];
}

/** Effective enabled set: stored switches applied over type defaults; always-on modules forced on. */
export function effectiveModules(type: ClientType, overrides: ReadonlyArray<{ moduleKey: string; enabled: boolean }>): Set<ModuleKey> {
  const set = new Set<ModuleKey>(defaultModulesFor(type));
  for (const o of overrides) {
    if (!MODULE_KEYS.includes(o.moduleKey as ModuleKey)) continue;
    if (o.enabled) set.add(o.moduleKey as ModuleKey);
    else set.delete(o.moduleKey as ModuleKey);
  }
  for (const d of defs) if ("alwaysOn" in d && d.alwaysOn) set.add(d.key);
  return set;
}

/** Modules that must be on for `key` to work, missing from `enabled`. */
export function missingDependencies(key: ModuleKey, enabled: Set<ModuleKey>): ModuleKey[] {
  const mod = getModule(key);
  if (!mod) return [];
  return (mod.dependsOn as ModuleKey[]).filter((d) => !enabled.has(d));
}

/** Modules currently enabled that depend on `key` (would break if `key` is switched off). */
export function dependents(key: ModuleKey, enabled: Set<ModuleKey>): ModuleKey[] {
  return defs.filter((d) => enabled.has(d.key) && (d.dependsOn as readonly string[]).includes(key)).map((d) => d.key);
}

// ---------------- Default roles ----------------

const P = (...keys: Permission[]) => keys;
const all = (prefixes: string[]) => ALL_PERMISSIONS.filter((p) => prefixes.some((x) => p.startsWith(x)));

export const DEFAULT_ROLES: ReadonlyArray<{ key: string; name: string; permissions: Permission[] }> = [
  { key: "owner", name: "Owner", permissions: [...ALL_PERMISSIONS] },
  {
    key: "admin", name: "Admin",
    permissions: ALL_PERMISSIONS.filter((p) => !["patient.clinical.view", "prescription.sign", "prescription.write", "prescription.amend", "lab.approve"].includes(p)),
  },
  {
    key: "doctor", name: "Doctor",
    permissions: P(
      "patient.view", "patient.create", "patient.update", "patient.clinical.view", "patient.documents",
      "appointment.view", "schedule.view", "opd.view", "opd.queue.manage", "vitals.record",
      "prescription.view", "prescription.write", "prescription.sign", "prescription.amend", "certificate.issue", "template.manage",
      "invoice.view", "report.view", "lab.view", "lab.order", "radiology.view", "radiology.order", "radiology.report",
      "ipd.view", "ipd.admit", "ipd.discharge", "nursing.view", "emergency.view", "emergency.triage", "emergency.mlc", "icu.chart",
      "ot.view", "ot.schedule", "ot.notes", "ot.emergency-override", "video.consult", "store.view", "diet.manage",
    ),
  },
  {
    key: "reception", name: "Reception",
    permissions: P(
      "patient.view", "patient.create", "patient.update", "patient.documents",
      "appointment.view", "appointment.create", "appointment.update", "appointment.cancel",
      "schedule.view", "opd.view", "opd.token.create", "opd.queue.manage", "vitals.record",
      "invoice.view", "invoice.create", "invoice.finalize", "invoice.discount", "payment.collect", "cash.close",
      "whatsapp.view", "whatsapp.takeover", "lead.view", "lead.manage", "ipd.view", "ipd.admit", "emergency.view", "emergency.triage",
      "insurance.view", "store.view", "ambulance.manage",
    ),
  },
  {
    key: "nurse", name: "Nurse",
    permissions: P(
      "patient.view", "patient.clinical.view", "opd.view", "vitals.record", "prescription.view",
      "ipd.view", "ipd.transfer", "nursing.view", "nursing.chart", "nursing.mar", "nursing.handover",
      "emergency.view", "emergency.triage", "icu.chart", "ot.view", "ot.notes", "lab.view", "lab.sample", "store.view", "diet.manage",
    ),
  },
  {
    key: "lab", name: "Laboratory",
    permissions: [...P("patient.view", "invoice.view", "store.view", "bloodbank.manage"), ...(all(["lab.", "radiology."]) as Permission[])],
  },
  {
    key: "pharmacy", name: "Pharmacy",
    permissions: [...P("patient.view", "prescription.view", "invoice.view", "invoice.create", "payment.collect"), ...(all(["pharmacy.", "supplier."]) as Permission[]), ...P("store.view")],
  },
  {
    key: "accounts", name: "Accounts",
    permissions: P(
      "invoice.view", "invoice.credit", "invoice.refund", "cash.close", "report.view", "report.financial",
      "accounts.view", "expense.manage", "vendor.pay", "hr.view", "hr.salary", "hr.commission", "insurance.view", "insurance.manage", "claim.manage",
    ),
  },
];

/** Permissions that expose clinical notes. Reception never gets them by default. */
export const CLINICAL_PERMISSIONS: Permission[] = ["patient.clinical.view", "prescription.view", "prescription.write"];
