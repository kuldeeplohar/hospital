-- CreateTable
CREATE TABLE "StaffShift" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffShift_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "Attendance" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "checkIn" TIMESTAMP(3),
    "checkOut" TIMESTAMP(3),
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Attendance_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "SalaryProfile" (
    "staffId" UUID NOT NULL,
    "monthlyPaise" INTEGER NOT NULL,
    "updatedBy" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalaryProfile_pkey" PRIMARY KEY ("staffId")
);
-- CreateTable
CREATE TABLE "SalaryRun" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "daysInMonth" INTEGER NOT NULL,
    "daysPresent" INTEGER NOT NULL,
    "grossPaise" INTEGER NOT NULL,
    "deductionsPaise" INTEGER NOT NULL,
    "netPaise" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PREPARED',
    "preparedBy" TEXT NOT NULL,
    "preparedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidBy" TEXT,
    "paidAt" TIMESTAMP(3),
    "paymentMode" TEXT,
    "reference" TEXT,

    CONSTRAINT "SalaryRun_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "CommissionRule" (
    "id" UUID NOT NULL,
    "doctorId" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "percentBp" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommissionRule_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "CommissionEntry" (
    "id" UUID NOT NULL,
    "doctorId" UUID NOT NULL,
    "chargeId" UUID NOT NULL,
    "ruleId" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "basePaise" INTEGER NOT NULL,
    "percentBp" INTEGER NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACCRUED',
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommissionEntry_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "Expense" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "category" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "VendorPayment" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "supplierId" UUID NOT NULL,
    "purchaseId" UUID,
    "date" DATE NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorPayment_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "Lead" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "source" TEXT NOT NULL,
    "interest" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "notes" TEXT,
    "followUpDate" DATE,
    "patientId" UUID,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "TreatmentPackage" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "pricePaise" INTEGER NOT NULL,
    "services" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TreatmentPackage_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "StaffShift_staffId_date_idx" ON "StaffShift"("staffId", "date");
-- CreateIndex
CREATE UNIQUE INDEX "Attendance_staffId_date_key" ON "Attendance"("staffId", "date");
-- CreateIndex
CREATE UNIQUE INDEX "SalaryRun_staffId_month_key" ON "SalaryRun"("staffId", "month");
-- CreateIndex
CREATE INDEX "CommissionRule_doctorId_idx" ON "CommissionRule"("doctorId");
-- CreateIndex
CREATE UNIQUE INDEX "CommissionEntry_chargeId_key" ON "CommissionEntry"("chargeId");
-- CreateIndex
CREATE INDEX "CommissionEntry_doctorId_month_idx" ON "CommissionEntry"("doctorId", "month");
-- CreateIndex
CREATE INDEX "Expense_date_idx" ON "Expense"("date");
-- CreateIndex
CREATE UNIQUE INDEX "VendorPayment_idempotencyKey_key" ON "VendorPayment"("idempotencyKey");
-- CreateIndex
CREATE INDEX "VendorPayment_supplierId_idx" ON "VendorPayment"("supplierId");
-- CreateIndex
CREATE INDEX "Lead_status_followUpDate_idx" ON "Lead"("status", "followUpDate");

-- Hand-written rules (Phase 8)
ALTER TABLE "StaffShift" ADD CONSTRAINT shift_range CHECK ("startMinute" >= 0 AND "endMinute" <= 1440 AND "startMinute" < "endMinute");
ALTER TABLE "StaffShift" ADD CONSTRAINT staff_shift_no_overlap
  EXCLUDE USING gist ("staffId" WITH =, date WITH =, int4range("startMinute", "endMinute") WITH &&);
ALTER TABLE "Attendance" ADD CONSTRAINT attendance_order CHECK ("checkOut" IS NULL OR ("checkIn" IS NOT NULL AND "checkOut" > "checkIn"));
ALTER TABLE "SalaryProfile" ADD CONSTRAINT salary_positive CHECK ("monthlyPaise" >= 0);
ALTER TABLE "SalaryRun" ADD CONSTRAINT salary_amounts CHECK ("netPaise" = "grossPaise" - "deductionsPaise" AND "netPaise" >= 0 AND status IN ('PREPARED', 'PAID'));
ALTER TABLE "CommissionRule" ADD CONSTRAINT commission_bp CHECK ("percentBp" BETWEEN 0 AND 10000);
ALTER TABLE "CommissionEntry" ADD CONSTRAINT commission_amount CHECK ("amountPaise" >= 0 AND status IN ('ACCRUED', 'PAID'));
ALTER TABLE "Expense" ADD CONSTRAINT expense_positive CHECK ("amountPaise" > 0);
ALTER TABLE "VendorPayment" ADD CONSTRAINT vendor_payment_positive CHECK ("amountPaise" > 0);
ALTER TABLE "Lead" ADD CONSTRAINT lead_status CHECK (status IN ('NEW', 'CONTACTED', 'CONVERTED', 'LOST'));
CREATE TRIGGER expense_append_only BEFORE UPDATE OR DELETE ON "Expense" FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
CREATE TRIGGER vendor_payment_append_only BEFORE UPDATE OR DELETE ON "VendorPayment" FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
