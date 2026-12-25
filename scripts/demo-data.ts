import type { ClientType } from "@/modules/registry";
import type { Actor } from "@/modules/core/domain/types";
import type { TenantContainer } from "@/shared/container";
import { addDays, istDate, istToUtc } from "@/shared/dates";

const key = () => crypto.randomUUID().replace(/-/g, "");

/** Invented names and numbers only. */
const PATIENTS = [
  { name: "Ramesh Kumar", gender: "MALE", dob: "1978-04-12", phone: "+919000000101" },
  { name: "Sunita Devi", gender: "FEMALE", dob: "1985-09-30", phone: "+919000000102" },
  { name: "Mohit Sharma", gender: "MALE", dob: "1996-01-05", phone: "+919000000103" },
  { name: "Kavita Yadav", gender: "FEMALE", dob: "1990-11-20", phone: "+919000000104" },
  { name: "राजेश गुप्ता", gender: "MALE", dob: "1965-07-15", phone: "+919000000105" },
  { name: "Anjali Verma", gender: "FEMALE", dob: "2001-02-28", phone: "+919000000106" },
  { name: "Baby Aarav", gender: "MALE", dob: "2022-06-10", phone: "+919000000102", guardian: "Sunita Devi" },
  { name: "Imran Khan", gender: "MALE", dob: "1982-12-01", phone: "+919000000108" },
] as const;

const DOCTORS: Record<ClientType, { name: string; spec: string; room: string; fee: number }[]> = {
  SMALL_CLINIC: [{ name: "Dr. Neha Sharma", spec: "General Physician", room: "1", fee: 40000 }],
  LARGE_CLINIC: [
    { name: "Dr. Neha Sharma", spec: "General Physician", room: "1", fee: 50000 },
    { name: "Dr. Arvind Rao", spec: "Paediatrics", room: "2", fee: 60000 },
    { name: "Dr. Farah Siddiqui", spec: "Gynaecology", room: "3", fee: 70000 },
  ],
  HOSPITAL: [
    { name: "Dr. Neha Sharma", spec: "Medicine", room: "OPD-1", fee: 60000 },
    { name: "Dr. Arvind Rao", spec: "Paediatrics", room: "OPD-2", fee: 70000 },
    { name: "Dr. Vikram Singh", spec: "General Surgery", room: "OPD-3", fee: 80000 },
  ],
};

export async function seedClinicDemoData(t: TenantContainer, type: ClientType, actor: Actor): Promise<void> {
  await seedPharmacy(t, type, actor);
  await seedWards(t, type, actor);
  await seedHospitalServices(t, type, actor);
  const profile = await t.settings.get("clinic.profile");
  if (!profile.timings) {
    const { _version, ...rest } = profile;
    await t.settings.set(actor, "clinic.profile", { ...rest, address: "12, Demo Market Road, Jaipur 302001", phone: "+919000000001", timings: "Mon–Sat 9:30 am – 1:30 pm, 5 – 8 pm. Sunday closed.", mapUrl: "https://maps.google.com/?q=Jaipur", stateCode: "08" }, _version);
  }
  const existingDoctors = await t.schedule.listDoctors();
  if (existingDoctors.length) return; // already seeded
  const doctors = [];
  for (const d of DOCTORS[type]) {
    const doc = await t.schedule.saveDoctor(actor, {
      doctorId: undefined, version: undefined, name: d.name, staffId: undefined, departmentId: undefined, qualification: "MBBS, MD",
      specialization: d.spec, registrationNo: undefined, room: d.room, bio: undefined, consultationFee: d.fee, followUpFee: Math.round(d.fee / 2),
      defaultSlotMinutes: 15, bookingWindowDays: 30, showOnWebsite: true, active: true,
    });
    for (const weekday of [1, 2, 3, 4, 5, 6]) {
      await t.schedule.addShift(actor, { doctorId: doc.id, weekday, start: 9 * 60 + 30, end: 13 * 60 + 30, slotMinutes: 15, breaks: [{ start: 11 * 60 + 30, end: 11 * 60 + 45 }] });
      await t.schedule.addShift(actor, { doctorId: doc.id, weekday, start: 17 * 60, end: 20 * 60, slotMinutes: 15, breaks: [] });
    }
    doctors.push(doc);
  }
  // Link the demo doctor login to the first doctor so the doctor screen shows their queue.
  const doctorStaff = (await t.repos.staff.list({ limit: 100 })).items.find((s) => s.roles.some((r) => r.key === "doctor"));
  if (doctorStaff && doctors[0]) {
    await t.schedule.saveDoctor(actor, { ...toInput(doctors[0]), doctorId: doctors[0].id, version: doctors[0].version, staffId: doctorStaff.id });
  }
  const patients = [];
  for (const p of PATIENTS) {
    patients.push(
      await t.patients.register(actor, {
        name: p.name, gender: p.gender, dob: p.dob, ageYears: undefined, phone: p.phone, phoneMissingReason: undefined, email: undefined,
        address: "Demo address", city: "Jaipur", pincode: "302001", bloodGroup: undefined, abhaNumber: undefined,
        guardianName: "guardian" in p ? p.guardian : undefined, guardianRelation: "guardian" in p ? "Mother" : undefined, notes: undefined,
        familyOfPatientId: undefined, familyRelation: undefined,
        allergies: p.name === "Ramesh Kumar" ? [{ allergen: "Penicillin", reaction: "Rash", severity: "MODERATE" }] : [],
        acknowledgedWarnings: [{ code: "DUPLICATE_SUSPECT", reason: "demo family" }, { code: "CHILD_NO_GUARDIAN", reason: "demo" }], idempotencyKey: key(),
      }),
    );
  }
  // A few appointments tomorrow
  const tomorrow = addDays(istDate(), 1);
  for (let i = 0; i < Math.min(4, patients.length); i++) {
    const doc = doctors[i % doctors.length]!;
    const startAt = istToUtc(tomorrow, 10 * 60 + i * 15);
    try {
      await t.appointments.book(actor, { patientId: patients[i]!.id, doctorId: doc.id, startAt, source: i % 2 ? "PHONE" : "RECEPTION", reason: "Fever", acknowledgedWarnings: [], idempotencyKey: key() });
    } catch {
      /* tomorrow may be Sunday (no timings) */
    }
  }
}

function toInput(d: Awaited<ReturnType<TenantContainer["schedule"]["getDoctor"]>>) {
  return {
    name: d.name, staffId: d.staffId ?? undefined, departmentId: d.departmentId ?? undefined, qualification: d.qualification ?? undefined,
    specialization: d.specialization ?? undefined, registrationNo: d.registrationNo ?? undefined, room: d.room ?? undefined, bio: d.bio ?? undefined,
    consultationFee: d.consultationFeePaise, followUpFee: d.followUpFeePaise, defaultSlotMinutes: d.defaultSlotMinutes, bookingWindowDays: d.bookingWindowDays,
    showOnWebsite: d.showOnWebsite, active: d.active,
  };
}

async function seedPharmacy(t: TenantContainer, type: ClientType, actor: Actor) {
  if (type === "SMALL_CLINIC") return;
  if ((await t.pharmacy.items({})).length) return;
  const supplier = await t.pharmacy.createSupplier(actor, { name: "Demo Medical Agencies" });
  const meds = [
    { code: "PCM650", name: "Paracetamol 650", strength: "650 mg", rxOnly: false, mrp: 3000, sale: 2800, cost: 1800 },
    { code: "AMOX500", name: "Amoxicillin 500", strength: "500 mg", rxOnly: true, mrp: 9000, sale: 8500, cost: 6000 },
    { code: "ORS", name: "ORS sachet", strength: "21 g", rxOnly: false, mrp: 2200, sale: 2000, cost: 1200 },
    { code: "CETZ10", name: "Cetirizine 10", strength: "10 mg", rxOnly: false, mrp: 2500, sale: 2300, cost: 1400 },
  ];
  const items = [];
  for (const m of meds) {
    items.push({ m, item: await t.pharmacy.saveItem(actor, { itemId: undefined, version: undefined, code: m.code, kind: "MEDICINE", name: m.name, genericName: undefined, form: "Tablet", strength: m.strength, unit: "strip", hsnCode: undefined, taxPercent: 0, rxOnly: m.rxOnly, reorderLevel: 10, active: true }) });
  }
  await t.pharmacy.purchase(actor, {
    supplierId: supplier.id, invoiceNo: "DEMO-001", invoiceDate: istDate(), idempotencyKey: key(),
    lines: items.map(({ m, item }, i) => ({ itemId: item.id, batchNo: `B${i + 1}24`, expiryDate: addDays(istDate(), 200 + i * 60), mfgDate: undefined, quantity: 100, cost: m.cost, mrp: m.mrp, salePrice: m.sale })),
  });
}

/** Hospital demo: two wards with a few beds so the bed board is not empty. */
async function seedWards(t: TenantContainer, type: ClientType, actor: Actor) {
  if (type !== "HOSPITAL") return;
  if (!(await t.ot.rooms()).length) for (const name of ["OT-1", "OT-2"]) await t.ot.createRoom(actor, { name });
  if ((await t.ipd.wards()).length) return;
  const general = await t.ipd.createWard(actor, { name: "General Ward", type: "GENERAL", dailyCharge: 1_200_00 });
  for (const code of ["G-1", "G-2", "G-3", "G-4"]) await t.ipd.addBed(actor, { wardId: general.id, code });
  const pvt = await t.ipd.createWard(actor, { name: "Private Rooms", type: "PRIVATE", dailyCharge: 3_500_00 });
  for (const code of ["P-101", "P-102"]) await t.ipd.addBed(actor, { wardId: pvt.id, code });
  const icu = await t.ipd.createWard(actor, { name: "ICU", type: "ICU", dailyCharge: 8_000_00 });
  for (const code of ["ICU-1", "ICU-2"]) await t.ipd.addBed(actor, { wardId: icu.id, code });
}

/** Hospital demo: an insurer and a TPA, an ambulance, two equipment items and a few blood units (all invented). */
async function seedHospitalServices(t: TenantContainer, type: ClientType, actor: Actor) {
  if (type !== "HOSPITAL") return;
  if (!(await t.insurance.insurers()).length) {
    await t.insurance.createInsurer(actor, { name: "Demo Health Insurance Co.", kind: "INSURER", requiredDocs: ["POLICY_COPY", "ID_PROOF"] });
    await t.insurance.createInsurer(actor, { name: "Demo TPA Services", kind: "TPA", requiredDocs: [] });
  }
  if (!(await t.store.ambulances()).length) await t.store.addAmbulance(actor, { regNumber: "RJ14-DEMO-01", kind: "BLS" });
  if (!(await t.store.equipment()).length) {
    await t.store.addEquipment(actor, { assetTag: "DEMO-VENT-01", name: "Ventilator", location: "ICU", serviceIntervalDays: 90, lastServiceOn: addDays(istDate(), -86) });
    await t.store.addEquipment(actor, { assetTag: "DEMO-DEFIB-01", name: "Defibrillator", location: "Emergency", serviceIntervalDays: 180, lastServiceOn: addDays(istDate(), -20) });
  }
  // One insured bill with a draft claim, so the insurance screens have something to show.
  if (!(await t.insurance.listClaims()).length) {
    const insurer = (await t.insurance.insurers()).find((i) => i.kind === "INSURER");
    const doctor = (await t.schedule.listDoctors())[0];
    const patient = (await t.repos.patients.search({ q: "Sunita", limit: 1 })).items[0];
    if (insurer && doctor && patient) {
      const tok = await t.opd.createWalkInToken(actor, { patientId: patient.id, doctorId: doctor.id, priority: "NORMAL", idempotencyKey: "demo-insured-visit-0001" });
      await t.billing.addCharge(actor, { encounterId: tok.encounterId, patientId: patient.id, category: "PROCEDURE", description: "Minor procedure (demo)", quantity: 1, unitPricePaise: 2_500_00, sourceType: "demo", sourceId: "demo-insured-charge" });
      const draft = await t.billing.createDraft(actor, { patientId: patient.id, encounterId: tok.encounterId, idempotencyKey: "demo-insured-bill-00001" });
      const inv = await t.billing.finalize({ ...actor, roleKeys: ["owner"] }, { invoiceId: draft.id, version: draft.version, acknowledgedWarnings: [{ code: "UNPAID_OLDER_BILL", reason: "demo data" }] });
      const policy = await t.insurance.addPolicy(actor, { patientId: patient.id, insurerId: insurer.id, tpaId: null, policyNumber: "DEMO-POL-0001", memberId: "DEMO-MEM-01", holderName: patient.name, validFrom: addDays(istDate(), -100), validTo: addDays(istDate(), 265), sumInsuredPaise: 3_00_000_00 });
      await t.insurance.createClaim(actor, { policyId: policy.id, invoiceId: inv.id, claimed: Math.round(inv.totalPaise * 0.8), acknowledgedWarnings: [], idempotencyKey: "demo-insured-claim-0001" });
    }
  }
  if (!(await t.store.bloodStock()).length) {
    for (const [n, g, c] of [["DEMO-BU-001", "O+", "PRBC"], ["DEMO-BU-002", "B+", "PRBC"], ["DEMO-BU-003", "A+", "FFP"]] as const) {
      await t.store.addBloodUnit(actor, { unitNumber: n, bloodGroup: g, component: c, collectedOn: addDays(istDate(), -2), expiresOn: addDays(istDate(), 33) });
    }
  }
}
