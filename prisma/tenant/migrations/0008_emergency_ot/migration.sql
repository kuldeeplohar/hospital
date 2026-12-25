-- CreateTable
CREATE TABLE "EmergencyCase" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "patientId" UUID NOT NULL,
    "encounterId" UUID NOT NULL,
    "arrivedAt" TIMESTAMPTZ(3) NOT NULL,
    "complaint" TEXT,
    "broughtBy" TEXT,
    "triageLevel" TEXT,
    "triagedAt" TIMESTAMPTZ(3),
    "triagedBy" TEXT,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "outcome" TEXT,
    "outcomeNote" TEXT,
    "closedAt" TIMESTAMPTZ(3),
    "admissionId" UUID,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "EmergencyCase_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "MlcRecord" (
    "id" UUID NOT NULL,
    "caseId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "mlcNumber" TEXT NOT NULL,
    "policeStation" TEXT,
    "informedTo" TEXT,
    "informedAt" TIMESTAMPTZ(3),
    "broughtBy" TEXT,
    "incident" TEXT NOT NULL,
    "injuries" TEXT NOT NULL,
    "filedBy" TEXT NOT NULL,
    "filedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MlcRecord_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "MlcAddendum" (
    "id" UUID NOT NULL,
    "mlcId" UUID NOT NULL,
    "note" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MlcAddendum_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "MonitoringEntry" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "encounterId" UUID NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL,
    "pulse" INTEGER,
    "systolic" INTEGER,
    "diastolic" INTEGER,
    "spo2" INTEGER,
    "respRate" INTEGER,
    "temperatureC" DECIMAL(4,1),
    "gcs" INTEGER,
    "fio2" INTEGER,
    "ventMode" TEXT,
    "intakeMl" INTEGER,
    "outputMl" INTEGER,
    "note" TEXT,
    "recordedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MonitoringEntry_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "OtRoom" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OtRoom_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "Surgery" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "patientId" UUID NOT NULL,
    "encounterId" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "surgeonId" UUID NOT NULL,
    "anaesthetistId" UUID,
    "procedure" TEXT NOT NULL,
    "anaesthesiaType" TEXT,
    "emergency" BOOLEAN NOT NULL DEFAULT false,
    "scheduledStart" TIMESTAMPTZ(3) NOT NULL,
    "scheduledEnd" TIMESTAMPTZ(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "chargePaise" INTEGER NOT NULL DEFAULT 0,
    "consentAt" TIMESTAMPTZ(3),
    "consentBy" TEXT,
    "consentRelation" TEXT,
    "consentWitness" TEXT,
    "consentTextVersion" TEXT,
    "consentRecordedBy" TEXT,
    "checklist" JSONB NOT NULL DEFAULT '{}',
    "overrideReason" TEXT,
    "overrideBy" TEXT,
    "startedAt" TIMESTAMPTZ(3),
    "endedAt" TIMESTAMPTZ(3),
    "operativeNote" TEXT,
    "noteSignedAt" TIMESTAMPTZ(3),
    "noteSignedBy" TEXT,
    "cancelReason" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Surgery_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "SurgeryConsumable" (
    "id" UUID NOT NULL,
    "surgeryId" UUID NOT NULL,
    "itemName" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPricePaise" INTEGER NOT NULL,
    "chargeId" UUID,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SurgeryConsumable_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "EmergencyCase_number_key" ON "EmergencyCase"("number");
-- CreateIndex
CREATE INDEX "EmergencyCase_status_arrivedAt_idx" ON "EmergencyCase"("status", "arrivedAt");
-- CreateIndex
CREATE INDEX "EmergencyCase_patientId_idx" ON "EmergencyCase"("patientId");
-- CreateIndex
CREATE UNIQUE INDEX "MlcRecord_caseId_key" ON "MlcRecord"("caseId");
-- CreateIndex
CREATE UNIQUE INDEX "MlcRecord_mlcNumber_key" ON "MlcRecord"("mlcNumber");
-- CreateIndex
CREATE INDEX "MlcAddendum_mlcId_createdAt_idx" ON "MlcAddendum"("mlcId", "createdAt");
-- CreateIndex
CREATE INDEX "MonitoringEntry_encounterId_recordedAt_idx" ON "MonitoringEntry"("encounterId", "recordedAt");
-- CreateIndex
CREATE UNIQUE INDEX "OtRoom_name_key" ON "OtRoom"("name");
-- CreateIndex
CREATE UNIQUE INDEX "Surgery_number_key" ON "Surgery"("number");
-- CreateIndex
CREATE INDEX "Surgery_scheduledStart_idx" ON "Surgery"("scheduledStart");
-- CreateIndex
CREATE INDEX "Surgery_patientId_idx" ON "Surgery"("patientId");
-- CreateIndex
CREATE INDEX "SurgeryConsumable_surgeryId_idx" ON "SurgeryConsumable"("surgeryId");
-- AddForeignKey
ALTER TABLE "SurgeryConsumable" ADD CONSTRAINT "SurgeryConsumable_surgeryId_fkey" FOREIGN KEY ("surgeryId") REFERENCES "Surgery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written rules (Phase 10)
ALTER TABLE "EmergencyCase" ADD CONSTRAINT er_status CHECK (status IN ('WAITING', 'IN_TREATMENT', 'CLOSED'));
ALTER TABLE "EmergencyCase" ADD CONSTRAINT er_triage CHECK ("triageLevel" IS NULL OR "triageLevel" IN ('RED', 'ORANGE', 'YELLOW', 'GREEN', 'BLUE'));
ALTER TABLE "EmergencyCase" ADD CONSTRAINT er_outcome CHECK ("outcome" IS NULL OR "outcome" IN ('DISCHARGED', 'ADMITTED', 'REFERRED', 'LAMA', 'DIED'));
ALTER TABLE "EmergencyCase" ADD CONSTRAINT er_closed_has_outcome CHECK ((status = 'CLOSED') = ("outcome" IS NOT NULL AND "closedAt" IS NOT NULL));
-- A filed MLC record is never edited or deleted; corrections are addenda.
CREATE TRIGGER mlc_append_only BEFORE UPDATE OR DELETE ON "MlcRecord" FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
CREATE TRIGGER mlc_addendum_append_only BEFORE UPDATE OR DELETE ON "MlcAddendum" FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
-- Monitoring chart entries are append-only and physically possible.
CREATE TRIGGER monitoring_append_only BEFORE UPDATE OR DELETE ON "MonitoringEntry" FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
ALTER TABLE "MonitoringEntry" ADD CONSTRAINT monitoring_spo2 CHECK (spo2 IS NULL OR spo2 BETWEEN 0 AND 100);
ALTER TABLE "MonitoringEntry" ADD CONSTRAINT monitoring_bp CHECK (systolic IS NULL OR diastolic IS NULL OR diastolic < systolic);
ALTER TABLE "MonitoringEntry" ADD CONSTRAINT monitoring_positive CHECK (COALESCE(pulse, 0) >= 0 AND COALESCE(systolic, 0) >= 0 AND COALESCE(diastolic, 0) >= 0 AND COALESCE("respRate", 0) >= 0 AND COALESCE("intakeMl", 0) >= 0 AND COALESCE("outputMl", 0) >= 0);
ALTER TABLE "MonitoringEntry" ADD CONSTRAINT monitoring_gcs CHECK (gcs IS NULL OR gcs BETWEEN 3 AND 15);
ALTER TABLE "MonitoringEntry" ADD CONSTRAINT monitoring_fio2 CHECK (fio2 IS NULL OR fio2 BETWEEN 21 AND 100);
-- Operation theatre: no room, surgeon or anaesthetist in two active surgeries at once.
ALTER TABLE "Surgery" ADD CONSTRAINT surgery_status CHECK (status IN ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'));
ALTER TABLE "Surgery" ADD CONSTRAINT surgery_range CHECK ("scheduledEnd" > "scheduledStart");
ALTER TABLE "Surgery" ADD CONSTRAINT surgery_charge CHECK ("chargePaise" >= 0);
ALTER TABLE "Surgery" ADD CONSTRAINT surgery_team_distinct CHECK ("anaesthetistId" IS NULL OR "anaesthetistId" <> "surgeonId");
ALTER TABLE "Surgery" ADD CONSTRAINT surgery_room_free
  EXCLUDE USING gist ("roomId" WITH =, tstzrange("scheduledStart", "scheduledEnd", '[)') WITH &&) WHERE (status IN ('SCHEDULED', 'IN_PROGRESS'));
ALTER TABLE "Surgery" ADD CONSTRAINT surgery_surgeon_free
  EXCLUDE USING gist ("surgeonId" WITH =, tstzrange("scheduledStart", "scheduledEnd", '[)') WITH &&) WHERE (status IN ('SCHEDULED', 'IN_PROGRESS'));
ALTER TABLE "Surgery" ADD CONSTRAINT surgery_anaesthetist_free
  EXCLUDE USING gist ("anaesthetistId" WITH =, tstzrange("scheduledStart", "scheduledEnd", '[)') WITH &&) WHERE (status IN ('SCHEDULED', 'IN_PROGRESS') AND "anaesthetistId" IS NOT NULL);
-- A signed operative note is final; a finished or cancelled surgery does not reopen.
CREATE OR REPLACE FUNCTION setu_surgery_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'SETU_IMMUTABLE: surgery records are never deleted' USING ERRCODE = 'P0001';
  END IF;
  IF OLD."noteSignedAt" IS NOT NULL AND (NEW."operativeNote" IS DISTINCT FROM OLD."operativeNote" OR NEW."noteSignedAt" IS DISTINCT FROM OLD."noteSignedAt" OR NEW."noteSignedBy" IS DISTINCT FROM OLD."noteSignedBy") THEN
    RAISE EXCEPTION 'SETU_IMMUTABLE: signed operative note cannot change' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status IN ('COMPLETED', 'CANCELLED') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'SETU_IMMUTABLE: closed surgery cannot reopen' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER surgery_guard BEFORE UPDATE OR DELETE ON "Surgery" FOR EACH ROW EXECUTE FUNCTION setu_surgery_guard();
ALTER TABLE "SurgeryConsumable" ADD CONSTRAINT consumable_qty CHECK (quantity > 0 AND "unitPricePaise" >= 0);
CREATE TRIGGER consumable_append_only BEFORE UPDATE OR DELETE ON "SurgeryConsumable" FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
-- One open emergency case per patient.
CREATE UNIQUE INDEX er_one_open_per_patient ON "EmergencyCase" ("patientId") WHERE status <> 'CLOSED';
