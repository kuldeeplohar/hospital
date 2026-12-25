-- CreateTable
CREATE TABLE "LabTest" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sampleType" TEXT NOT NULL,
    "valueType" TEXT NOT NULL,
    "unit" TEXT,
    "options" TEXT[],
    "pricePaise" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "LabTest_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "LabReferenceRange" (
    "id" UUID NOT NULL,
    "testId" UUID NOT NULL,
    "gender" TEXT,
    "minAgeYears" INTEGER NOT NULL DEFAULT 0,
    "maxAgeYears" INTEGER NOT NULL DEFAULT 120,
    "low" DECIMAL(12,3),
    "high" DECIMAL(12,3),
    "criticalLow" DECIMAL(12,3),
    "criticalHigh" DECIMAL(12,3),
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabReferenceRange_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "LabOrder" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "patientId" UUID NOT NULL,
    "encounterId" UUID NOT NULL,
    "prescriptionId" UUID,
    "status" TEXT NOT NULL DEFAULT 'ORDERED',
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "LabOrder_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "LabOrderTest" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "testId" UUID NOT NULL,
    "sampleId" UUID,

    CONSTRAINT "LabOrderTest_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "LabSample" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "barcode" TEXT NOT NULL,
    "sampleType" TEXT NOT NULL,
    "collectedAt" TIMESTAMP(3) NOT NULL,
    "collectedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LabSample_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "LabResult" (
    "id" UUID NOT NULL,
    "orderTestId" UUID NOT NULL,
    "valueNumber" DECIMAL(12,3),
    "valueText" TEXT,
    "flag" TEXT NOT NULL DEFAULT 'NORMAL',
    "warningReason" TEXT,
    "enteredBy" TEXT NOT NULL,
    "enteredAt" TIMESTAMP(3) NOT NULL,
    "criticalAckBy" TEXT,
    "criticalAckAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "LabResult_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "ReportDelivery" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "orderId" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportDelivery_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "RadiologyOrder" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "patientId" UUID NOT NULL,
    "encounterId" UUID NOT NULL,
    "modality" TEXT NOT NULL,
    "studyName" TEXT NOT NULL,
    "pricePaise" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ORDERED',
    "reportText" TEXT,
    "reportedBy" TEXT,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RadiologyOrder_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "RadiologyFile" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "fileKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RadiologyFile_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "LabTest_code_key" ON "LabTest"("code");
-- CreateIndex
CREATE INDEX "LabReferenceRange_testId_idx" ON "LabReferenceRange"("testId");
-- CreateIndex
CREATE UNIQUE INDEX "LabOrder_number_key" ON "LabOrder"("number");
-- CreateIndex
CREATE INDEX "LabOrder_patientId_idx" ON "LabOrder"("patientId");
-- CreateIndex
CREATE INDEX "LabOrder_status_createdAt_idx" ON "LabOrder"("status", "createdAt");
-- CreateIndex
CREATE INDEX "LabOrderTest_orderId_idx" ON "LabOrderTest"("orderId");
-- CreateIndex
CREATE UNIQUE INDEX "LabSample_barcode_key" ON "LabSample"("barcode");
-- CreateIndex
CREATE UNIQUE INDEX "LabResult_orderTestId_key" ON "LabResult"("orderTestId");
-- CreateIndex
CREATE INDEX "ReportDelivery_orderId_idx" ON "ReportDelivery"("orderId");
-- CreateIndex
CREATE UNIQUE INDEX "RadiologyOrder_number_key" ON "RadiologyOrder"("number");
-- CreateIndex
CREATE INDEX "RadiologyOrder_patientId_idx" ON "RadiologyOrder"("patientId");
-- AddForeignKey
ALTER TABLE "LabReferenceRange" ADD CONSTRAINT "LabReferenceRange_testId_fkey" FOREIGN KEY ("testId") REFERENCES "LabTest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "LabOrderTest" ADD CONSTRAINT "LabOrderTest_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "LabOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "LabResult" ADD CONSTRAINT "LabResult_orderTestId_fkey" FOREIGN KEY ("orderTestId") REFERENCES "LabOrderTest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "RadiologyFile" ADD CONSTRAINT "RadiologyFile_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "RadiologyOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written rules (Phase 7)
ALTER TABLE "LabTest" ADD CONSTRAINT lab_value_type CHECK ("valueType" IN ('NUMBER', 'TEXT', 'OPTION'));
ALTER TABLE "LabOrder" ADD CONSTRAINT lab_order_status CHECK (status IN ('ORDERED', 'SAMPLE_COLLECTED', 'RESULTED', 'APPROVED', 'CANCELLED'));
ALTER TABLE "LabOrder" ADD CONSTRAINT lab_order_approval CHECK (status <> 'APPROVED' OR ("approvedBy" IS NOT NULL AND "approvedAt" IS NOT NULL));
ALTER TABLE "RadiologyOrder" ADD CONSTRAINT rad_order_status CHECK (status IN ('ORDERED', 'UPLOADED', 'REPORTED', 'APPROVED', 'CANCELLED'));
ALTER TABLE "RadiologyOrder" ADD CONSTRAINT rad_order_approval CHECK (status <> 'APPROVED' OR ("approvedBy" IS NOT NULL AND "reportText" IS NOT NULL));
ALTER TABLE "LabResult" ADD CONSTRAINT lab_result_flag CHECK (flag IN ('NORMAL', 'LOW', 'HIGH', 'CRITICAL_LOW', 'CRITICAL_HIGH', 'ABNORMAL'));

-- Approved reports are final: results and approved orders cannot change.
CREATE OR REPLACE FUNCTION setu_lab_result_guard() RETURNS trigger AS $$
DECLARE st text;
BEGIN
  SELECT o.status INTO st FROM "LabOrder" o JOIN "LabOrderTest" t ON t."orderId" = o.id
    WHERE t.id = COALESCE(NEW."orderTestId", OLD."orderTestId");
  IF st = 'APPROVED' THEN
    RAISE EXCEPTION 'SETU_IMMUTABLE: results of an approved report cannot change' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER lab_result_guard BEFORE INSERT OR UPDATE OR DELETE ON "LabResult"
  FOR EACH ROW EXECUTE FUNCTION setu_lab_result_guard();

CREATE OR REPLACE FUNCTION setu_approved_order_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.status = 'APPROVED' THEN
    RAISE EXCEPTION 'SETU_IMMUTABLE: approved report cannot be deleted' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'APPROVED' THEN
    RAISE EXCEPTION 'SETU_IMMUTABLE: approved report cannot change' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER lab_order_guard BEFORE UPDATE OR DELETE ON "LabOrder" FOR EACH ROW EXECUTE FUNCTION setu_approved_order_guard();
CREATE TRIGGER rad_order_guard BEFORE UPDATE OR DELETE ON "RadiologyOrder" FOR EACH ROW EXECUTE FUNCTION setu_approved_order_guard();

-- An unapproved report can never be delivered to a patient.
CREATE OR REPLACE FUNCTION setu_delivery_guard() RETURNS trigger AS $$
DECLARE st text;
BEGIN
  IF NEW.kind = 'LAB' THEN SELECT status INTO st FROM "LabOrder" WHERE id = NEW."orderId";
  ELSIF NEW.kind = 'RADIOLOGY' THEN SELECT status INTO st FROM "RadiologyOrder" WHERE id = NEW."orderId";
  END IF;
  IF st IS DISTINCT FROM 'APPROVED' THEN
    RAISE EXCEPTION 'SETU_NOT_APPROVED: report is not approved' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER report_delivery_guard BEFORE INSERT ON "ReportDelivery" FOR EACH ROW EXECUTE FUNCTION setu_delivery_guard();
CREATE TRIGGER report_delivery_append_only BEFORE UPDATE OR DELETE ON "ReportDelivery" FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
