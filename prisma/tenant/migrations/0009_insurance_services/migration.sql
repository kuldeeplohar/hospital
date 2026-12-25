-- AlterEnum
ALTER TYPE "PaymentMode" ADD VALUE 'INSURANCE';
-- CreateTable
CREATE TABLE "Insurer" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'INSURER',
    "requiredDocs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Insurer_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "InsurancePolicy" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "insurerId" UUID NOT NULL,
    "tpaId" UUID,
    "policyNumber" TEXT NOT NULL,
    "memberId" TEXT,
    "holderName" TEXT NOT NULL,
    "validFrom" DATE NOT NULL,
    "validTo" DATE NOT NULL,
    "sumInsuredPaise" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InsurancePolicy_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "PreAuth" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "policyId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "encounterId" UUID NOT NULL,
    "admissionId" UUID,
    "requestedPaise" INTEGER NOT NULL,
    "approvedPaise" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "insurerRef" TEXT,
    "notes" TEXT,
    "requestedAt" TIMESTAMPTZ(3) NOT NULL,
    "decidedAt" TIMESTAMPTZ(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PreAuth_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "Claim" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "policyId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "preAuthId" UUID,
    "claimedPaise" INTEGER NOT NULL,
    "approvedPaise" INTEGER,
    "settledPaise" INTEGER NOT NULL DEFAULT 0,
    "tdsPaise" INTEGER NOT NULL DEFAULT 0,
    "disallowedPaise" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "insurerRef" TEXT,
    "settlementRef" TEXT,
    "submittedAt" TIMESTAMPTZ(3),
    "settledAt" TIMESTAMPTZ(3),
    "closeReason" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Claim_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "ClaimDocument" (
    "id" UUID NOT NULL,
    "claimId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "documentId" UUID NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClaimDocument_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "ClaimQuery" (
    "id" UUID NOT NULL,
    "claimId" UUID NOT NULL,
    "question" TEXT NOT NULL,
    "raisedAt" TIMESTAMPTZ(3) NOT NULL,
    "response" TEXT,
    "respondedAt" TIMESTAMPTZ(3),
    "respondedBy" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClaimQuery_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "BloodUnit" (
    "id" UUID NOT NULL,
    "unitNumber" TEXT NOT NULL,
    "bloodGroup" TEXT NOT NULL,
    "component" TEXT NOT NULL,
    "volumeMl" INTEGER,
    "source" TEXT,
    "collectedOn" DATE NOT NULL,
    "expiresOn" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "patientId" UUID,
    "crossmatch" TEXT,
    "issuedAt" TIMESTAMPTZ(3),
    "issuedBy" TEXT,
    "discardReason" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "BloodUnit_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "Ambulance" (
    "id" UUID NOT NULL,
    "regNumber" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'BLS',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Ambulance_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "AmbulanceTrip" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "ambulanceId" UUID NOT NULL,
    "patientId" UUID,
    "callerName" TEXT,
    "callerPhone" TEXT,
    "pickup" TEXT NOT NULL,
    "dropAt" TEXT NOT NULL,
    "driverName" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DISPATCHED',
    "dispatchedAt" TIMESTAMPTZ(3) NOT NULL,
    "completedAt" TIMESTAMPTZ(3),
    "distanceKm" DECIMAL(7,1),
    "chargePaise" INTEGER NOT NULL DEFAULT 0,
    "chargeId" UUID,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AmbulanceTrip_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "DietOrder" (
    "id" UUID NOT NULL,
    "admissionId" UUID NOT NULL,
    "dietType" TEXT NOT NULL,
    "notes" TEXT,
    "startAt" TIMESTAMPTZ(3) NOT NULL,
    "endAt" TIMESTAMPTZ(3),
    "orderedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DietOrder_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "Equipment" (
    "id" UUID NOT NULL,
    "assetTag" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "location" TEXT,
    "serviceIntervalDays" INTEGER NOT NULL,
    "lastServiceOn" DATE,
    "nextServiceOn" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OK',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Equipment_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "EquipmentServiceLog" (
    "id" UUID NOT NULL,
    "equipmentId" UUID NOT NULL,
    "servicedOn" DATE NOT NULL,
    "vendor" TEXT,
    "notes" TEXT,
    "costPaise" INTEGER NOT NULL DEFAULT 0,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EquipmentServiceLog_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "Insurer_name_key" ON "Insurer"("name");
-- CreateIndex
CREATE INDEX "InsurancePolicy_patientId_idx" ON "InsurancePolicy"("patientId");
-- CreateIndex
CREATE UNIQUE INDEX "InsurancePolicy_insurerId_policyNumber_patientId_key" ON "InsurancePolicy"("insurerId", "policyNumber", "patientId");
-- CreateIndex
CREATE UNIQUE INDEX "PreAuth_number_key" ON "PreAuth"("number");
-- CreateIndex
CREATE INDEX "PreAuth_patientId_idx" ON "PreAuth"("patientId");
-- CreateIndex
CREATE INDEX "PreAuth_encounterId_idx" ON "PreAuth"("encounterId");
-- CreateIndex
CREATE UNIQUE INDEX "Claim_number_key" ON "Claim"("number");
-- CreateIndex
CREATE INDEX "Claim_invoiceId_idx" ON "Claim"("invoiceId");
-- CreateIndex
CREATE INDEX "Claim_patientId_idx" ON "Claim"("patientId");
-- CreateIndex
CREATE INDEX "Claim_status_idx" ON "Claim"("status");
-- CreateIndex
CREATE INDEX "ClaimDocument_claimId_idx" ON "ClaimDocument"("claimId");
-- CreateIndex
CREATE UNIQUE INDEX "ClaimDocument_claimId_documentId_key" ON "ClaimDocument"("claimId", "documentId");
-- CreateIndex
CREATE INDEX "ClaimQuery_claimId_idx" ON "ClaimQuery"("claimId");
-- CreateIndex
CREATE UNIQUE INDEX "BloodUnit_unitNumber_key" ON "BloodUnit"("unitNumber");
-- CreateIndex
CREATE INDEX "BloodUnit_status_bloodGroup_component_idx" ON "BloodUnit"("status", "bloodGroup", "component");
-- CreateIndex
CREATE UNIQUE INDEX "Ambulance_regNumber_key" ON "Ambulance"("regNumber");
-- CreateIndex
CREATE UNIQUE INDEX "AmbulanceTrip_number_key" ON "AmbulanceTrip"("number");
-- CreateIndex
CREATE INDEX "AmbulanceTrip_ambulanceId_status_idx" ON "AmbulanceTrip"("ambulanceId", "status");
-- CreateIndex
CREATE INDEX "DietOrder_admissionId_idx" ON "DietOrder"("admissionId");
-- CreateIndex
CREATE UNIQUE INDEX "Equipment_assetTag_key" ON "Equipment"("assetTag");
-- CreateIndex
CREATE INDEX "EquipmentServiceLog_equipmentId_servicedOn_idx" ON "EquipmentServiceLog"("equipmentId", "servicedOn");

-- Hand-written rules (Phase 11)
ALTER TABLE "Insurer" ADD CONSTRAINT insurer_kind CHECK (kind IN ('INSURER', 'TPA', 'GOVT_SCHEME', 'CORPORATE'));
ALTER TABLE "InsurancePolicy" ADD CONSTRAINT policy_dates CHECK ("validTo" >= "validFrom");
ALTER TABLE "InsurancePolicy" ADD CONSTRAINT policy_sum CHECK ("sumInsuredPaise" IS NULL OR "sumInsuredPaise" >= 0);
ALTER TABLE "PreAuth" ADD CONSTRAINT preauth_status CHECK (status IN ('SUBMITTED', 'QUERY', 'APPROVED', 'PARTIAL', 'REJECTED', 'CANCELLED'));
ALTER TABLE "PreAuth" ADD CONSTRAINT preauth_amounts CHECK ("requestedPaise" > 0 AND ("approvedPaise" IS NULL OR "approvedPaise" >= 0));
ALTER TABLE "Claim" ADD CONSTRAINT claim_status CHECK (status IN ('DRAFT', 'SUBMITTED', 'QUERY', 'APPROVED', 'SETTLED', 'REJECTED', 'CANCELLED'));
ALTER TABLE "Claim" ADD CONSTRAINT claim_amounts CHECK ("claimedPaise" > 0 AND "settledPaise" >= 0 AND "tdsPaise" >= 0 AND "disallowedPaise" >= 0 AND ("approvedPaise" IS NULL OR ("approvedPaise" >= 0 AND "approvedPaise" <= "claimedPaise")));
ALTER TABLE "Claim" ADD CONSTRAINT claim_settle_within_approved CHECK ("settledPaise" + "tdsPaise" <= COALESCE("approvedPaise", 0) OR ("settledPaise" = 0 AND "tdsPaise" = 0));
ALTER TABLE "Claim" ADD CONSTRAINT claim_settled_has_date CHECK (status <> 'SETTLED' OR "settledAt" IS NOT NULL);
CREATE TRIGGER claim_document_append_only BEFORE UPDATE OR DELETE ON "ClaimDocument" FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
-- A settled claim is final.
CREATE OR REPLACE FUNCTION setu_claim_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'SETU_IMMUTABLE: claims are never deleted' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status IN ('SETTLED', 'REJECTED', 'CANCELLED') THEN
    RAISE EXCEPTION 'SETU_IMMUTABLE: closed claim cannot change' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER claim_guard BEFORE UPDATE OR DELETE ON "Claim" FOR EACH ROW EXECUTE FUNCTION setu_claim_guard();

ALTER TABLE "BloodUnit" ADD CONSTRAINT blood_group CHECK ("bloodGroup" IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'));
ALTER TABLE "BloodUnit" ADD CONSTRAINT blood_component CHECK (component IN ('WB', 'PRBC', 'FFP', 'PLT', 'CRYO'));
ALTER TABLE "BloodUnit" ADD CONSTRAINT blood_status CHECK (status IN ('AVAILABLE', 'RESERVED', 'ISSUED', 'DISCARDED'));
ALTER TABLE "BloodUnit" ADD CONSTRAINT blood_dates CHECK ("expiresOn" >= "collectedOn");
ALTER TABLE "BloodUnit" ADD CONSTRAINT blood_issue_complete CHECK (status <> 'ISSUED' OR ("patientId" IS NOT NULL AND crossmatch = 'COMPATIBLE' AND "issuedAt" IS NOT NULL));
CREATE OR REPLACE FUNCTION setu_blood_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'SETU_IMMUTABLE: blood units are never deleted' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status IN ('ISSUED', 'DISCARDED') THEN
    RAISE EXCEPTION 'SETU_IMMUTABLE: issued or discarded unit cannot change' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER blood_unit_guard BEFORE UPDATE OR DELETE ON "BloodUnit" FOR EACH ROW EXECUTE FUNCTION setu_blood_guard();

ALTER TABLE "AmbulanceTrip" ADD CONSTRAINT trip_status CHECK (status IN ('DISPATCHED', 'COMPLETED', 'CANCELLED'));
ALTER TABLE "AmbulanceTrip" ADD CONSTRAINT trip_charge CHECK ("chargePaise" >= 0 AND ("distanceKm" IS NULL OR "distanceKm" >= 0));
ALTER TABLE "AmbulanceTrip" ADD CONSTRAINT trip_completed_after CHECK ("completedAt" IS NULL OR "completedAt" >= "dispatchedAt");
-- One vehicle, one trip at a time.
CREATE UNIQUE INDEX ambulance_one_active_trip ON "AmbulanceTrip" ("ambulanceId") WHERE status = 'DISPATCHED';

-- One running diet order per admission.
CREATE UNIQUE INDEX diet_one_active_per_admission ON "DietOrder" ("admissionId") WHERE "endAt" IS NULL;
ALTER TABLE "DietOrder" ADD CONSTRAINT diet_range CHECK ("endAt" IS NULL OR "endAt" >= "startAt");

ALTER TABLE "Equipment" ADD CONSTRAINT equipment_interval CHECK ("serviceIntervalDays" BETWEEN 1 AND 3650);
ALTER TABLE "Equipment" ADD CONSTRAINT equipment_status CHECK (status IN ('OK', 'SERVICE_DUE', 'OVERDUE', 'OUT_OF_ORDER'));
ALTER TABLE "EquipmentServiceLog" ADD CONSTRAINT equipment_service_cost CHECK ("costPaise" >= 0);
CREATE TRIGGER equipment_service_append_only BEFORE UPDATE OR DELETE ON "EquipmentServiceLog" FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
