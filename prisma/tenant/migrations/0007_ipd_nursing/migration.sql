-- CreateTable
CREATE TABLE "Ward" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'GENERAL',
    "dailyChargePaise" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Ward_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "Bed" (
    "id" UUID NOT NULL,
    "wardId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Bed_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "Admission" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "patientId" UUID NOT NULL,
    "encounterId" UUID NOT NULL,
    "admittingDoctorId" UUID,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ADMITTED',
    "admittedAt" TIMESTAMPTZ(3) NOT NULL,
    "dischargedAt" TIMESTAMPTZ(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Admission_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "BedStay" (
    "id" UUID NOT NULL,
    "admissionId" UUID NOT NULL,
    "bedId" UUID NOT NULL,
    "startAt" TIMESTAMPTZ(3) NOT NULL,
    "endAt" TIMESTAMPTZ(3),
    "dailyChargePaise" INTEGER NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BedStay_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "MedicationOrder" (
    "id" UUID NOT NULL,
    "admissionId" UUID NOT NULL,
    "medicineName" TEXT NOT NULL,
    "dose" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "times" TEXT[],
    "instructions" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "startAt" TIMESTAMPTZ(3) NOT NULL,
    "stoppedAt" TIMESTAMPTZ(3),
    "orderedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MedicationOrder_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "MedicationAdministration" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "admissionId" UUID NOT NULL,
    "scheduledAt" TIMESTAMPTZ(3) NOT NULL,
    "givenAt" TIMESTAMPTZ(3) NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "givenBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MedicationAdministration_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "NursingNote" (
    "id" UUID NOT NULL,
    "admissionId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NursingNote_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "DischargeSummary" (
    "id" UUID NOT NULL,
    "admissionId" UUID NOT NULL,
    "diagnosis" TEXT,
    "courseInHospital" TEXT,
    "procedures" TEXT,
    "conditionAtDischarge" TEXT,
    "medicationsAdvice" TEXT,
    "followUp" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "signedBy" TEXT,
    "signedAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DischargeSummary_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "Bed_code_key" ON "Bed"("code");
-- CreateIndex
CREATE UNIQUE INDEX "Admission_number_key" ON "Admission"("number");
-- CreateIndex
CREATE INDEX "Admission_patientId_idx" ON "Admission"("patientId");
-- CreateIndex
CREATE INDEX "Admission_status_idx" ON "Admission"("status");
-- CreateIndex
CREATE INDEX "BedStay_admissionId_idx" ON "BedStay"("admissionId");
-- CreateIndex
CREATE INDEX "BedStay_bedId_idx" ON "BedStay"("bedId");
-- CreateIndex
CREATE INDEX "MedicationOrder_admissionId_status_idx" ON "MedicationOrder"("admissionId", "status");
-- CreateIndex
CREATE INDEX "MedicationAdministration_admissionId_idx" ON "MedicationAdministration"("admissionId");
-- CreateIndex
CREATE UNIQUE INDEX "MedicationAdministration_orderId_scheduledAt_key" ON "MedicationAdministration"("orderId", "scheduledAt");
-- CreateIndex
CREATE INDEX "NursingNote_admissionId_createdAt_idx" ON "NursingNote"("admissionId", "createdAt");
-- CreateIndex
CREATE UNIQUE INDEX "DischargeSummary_admissionId_key" ON "DischargeSummary"("admissionId");
-- AddForeignKey
ALTER TABLE "Bed" ADD CONSTRAINT "Bed_wardId_fkey" FOREIGN KEY ("wardId") REFERENCES "Ward"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "BedStay" ADD CONSTRAINT "BedStay_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "Admission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written rules (Phase 9)
ALTER TABLE "Bed" ADD CONSTRAINT bed_status CHECK (status IN ('AVAILABLE', 'OCCUPIED', 'BLOCKED', 'CLEANING'));
ALTER TABLE "Ward" ADD CONSTRAINT ward_charge CHECK ("dailyChargePaise" >= 0);
ALTER TABLE "Admission" ADD CONSTRAINT admission_status CHECK (status IN ('ADMITTED', 'DISCHARGED', 'CANCELLED'));
ALTER TABLE "Admission" ADD CONSTRAINT admission_discharge_after CHECK ("dischargedAt" IS NULL OR "dischargedAt" > "admittedAt");
-- One active admission per patient.
CREATE UNIQUE INDEX admission_one_active_per_patient ON "Admission" ("patientId") WHERE status = 'ADMITTED';
-- One bed holds one patient at a time: no two stays on the same bed may overlap in time.
ALTER TABLE "BedStay" ADD CONSTRAINT bed_stay_range CHECK ("endAt" IS NULL OR "endAt" > "startAt");
ALTER TABLE "BedStay" ADD CONSTRAINT bed_one_patient
  EXCLUDE USING gist ("bedId" WITH =, tstzrange("startAt", COALESCE("endAt", 'infinity'::timestamptz), '[)') WITH &&);
CREATE UNIQUE INDEX bed_stay_one_open_per_admission ON "BedStay" ("admissionId") WHERE "endAt" IS NULL;
ALTER TABLE "MedicationOrder" ADD CONSTRAINT med_order_status CHECK (status IN ('ACTIVE', 'STOPPED'));
ALTER TABLE "MedicationAdministration" ADD CONSTRAINT mar_status CHECK (status IN ('GIVEN', 'MISSED', 'REFUSED', 'HELD'));
ALTER TABLE "DischargeSummary" ADD CONSTRAINT discharge_status CHECK (status IN ('DRAFT', 'SIGNED'));
CREATE TRIGGER mar_append_only BEFORE UPDATE OR DELETE ON "MedicationAdministration" FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
CREATE TRIGGER nursing_note_append_only BEFORE UPDATE OR DELETE ON "NursingNote" FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
CREATE OR REPLACE FUNCTION setu_signed_summary_guard() RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'SIGNED' THEN
    RAISE EXCEPTION 'SETU_IMMUTABLE: signed discharge summary cannot change' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER discharge_summary_guard BEFORE UPDATE OR DELETE ON "DischargeSummary" FOR EACH ROW EXECUTE FUNCTION setu_signed_summary_guard();
