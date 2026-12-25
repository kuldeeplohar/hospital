-- Constraints Prisma cannot express. Hand-written; keep backward compatible.

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ---------- Generic helpers ----------
CREATE OR REPLACE FUNCTION setu_block_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'SETU_IMMUTABLE: % on % is not allowed', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

-- Append-only tables
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
CREATE TRIGGER appointment_event_append_only BEFORE UPDATE OR DELETE ON "AppointmentEvent"
  FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
CREATE TRIGGER consent_append_only BEFORE UPDATE OR DELETE ON "Consent"
  FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
CREATE TRIGGER patient_merge_append_only BEFORE UPDATE OR DELETE ON "PatientMerge"
  FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
CREATE TRIGGER certificate_immutable BEFORE UPDATE OR DELETE ON "Certificate"
  FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
CREATE TRIGGER credit_note_immutable BEFORE UPDATE OR DELETE ON "CreditNote"
  FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
CREATE TRIGGER payment_immutable BEFORE UPDATE OR DELETE ON "Payment"
  FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
CREATE TRIGGER refund_immutable BEFORE UPDATE OR DELETE ON "Refund"
  FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
CREATE TRIGGER cash_closing_immutable BEFORE UPDATE OR DELETE ON "CashClosing"
  FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();

-- ---------- Branch ----------
CREATE UNIQUE INDEX branch_single_default ON "Branch" ("isDefault") WHERE "isDefault";
CREATE UNIQUE INDEX department_single_default ON "Department" ("branchId") WHERE "isDefault";
ALTER TABLE "Counter" ADD CONSTRAINT counter_non_negative CHECK (value >= 0);

-- ---------- Patients ----------
ALTER TABLE "Patient" ADD CONSTRAINT patient_phone_e164
  CHECK (phone IS NULL OR phone ~ '^\+[1-9][0-9]{7,14}$');
ALTER TABLE "Patient" ADD CONSTRAINT patient_phone_or_reason
  CHECK (phone IS NOT NULL OR "phoneMissingReason" IS NOT NULL OR "isUnknown");
ALTER TABLE "Patient" ADD CONSTRAINT patient_name_length
  CHECK (char_length(name) BETWEEN 1 AND 100);
ALTER TABLE "Patient" ADD CONSTRAINT patient_pincode
  CHECK (pincode IS NULL OR pincode ~ '^[1-9][0-9]{5}$');
ALTER TABLE "Patient" ADD CONSTRAINT patient_abha
  CHECK ("abhaNumber" IS NULL OR "abhaNumber" ~ '^[0-9]{14}$');
CREATE INDEX patient_name_trgm ON "Patient" USING gin ("nameSearch" gin_trgm_ops);

-- ---------- Schedule ----------
ALTER TABLE "DoctorSchedule" ADD CONSTRAINT schedule_weekday CHECK (weekday BETWEEN 0 AND 6);
ALTER TABLE "DoctorSchedule" ADD CONSTRAINT schedule_range
  CHECK ("startMinute" >= 0 AND "endMinute" <= 1440 AND "startMinute" < "endMinute");
ALTER TABLE "DoctorSchedule" ADD CONSTRAINT schedule_slot CHECK ("slotMinutes" BETWEEN 5 AND 120);
ALTER TABLE "DoctorSchedule" ADD CONSTRAINT schedule_no_overlap
  EXCLUDE USING gist ("doctorId" WITH =, weekday WITH =, int4range("startMinute", "endMinute") WITH &&)
  WHERE (active);
ALTER TABLE "DoctorLeave" ADD CONSTRAINT leave_range CHECK ("startDate" <= "endDate");
ALTER TABLE "Doctor" ADD CONSTRAINT doctor_fees CHECK ("consultationFeePaise" >= 0 AND "followUpFeePaise" >= 0);
ALTER TABLE "Doctor" ADD CONSTRAINT doctor_slot CHECK ("defaultSlotMinutes" BETWEEN 5 AND 120);
ALTER TABLE "Doctor" ADD CONSTRAINT doctor_window CHECK ("bookingWindowDays" BETWEEN 1 AND 365);

-- ---------- Appointments: no double booking, enforced by the database ----------
ALTER TABLE "Appointment" ADD CONSTRAINT appointment_range CHECK ("endAt" > "startAt");
ALTER TABLE "Appointment" ADD CONSTRAINT appointment_no_double_booking
  EXCLUDE USING gist ("doctorId" WITH =, tstzrange("startAt", "endAt", '[)') WITH &&)
  WHERE (status IN ('HELD', 'BOOKED', 'CONFIRMED', 'CHECKED_IN', 'IN_CONSULTATION', 'COMPLETED'));
ALTER TABLE "Appointment" ADD CONSTRAINT appointment_hold_has_expiry
  CHECK (status <> 'HELD' OR "holdExpiresAt" IS NOT NULL);
ALTER TABLE "Appointment" ADD CONSTRAINT appointment_patient_after_hold
  CHECK (status IN ('HELD', 'EXPIRED', 'CANCELLED') OR "patientId" IS NOT NULL);

-- ---------- Vitals ----------
ALTER TABLE "Vitals" ADD CONSTRAINT vitals_spo2 CHECK (spo2 IS NULL OR spo2 BETWEEN 1 AND 100);
ALTER TABLE "Vitals" ADD CONSTRAINT vitals_bp
  CHECK (systolic IS NULL OR diastolic IS NULL OR diastolic < systolic);
ALTER TABLE "Vitals" ADD CONSTRAINT vitals_positive CHECK (
  (pulse IS NULL OR pulse > 0) AND ("respRate" IS NULL OR "respRate" > 0) AND
  (systolic IS NULL OR systolic > 0) AND (diastolic IS NULL OR diastolic > 0) AND
  ("heightCm" IS NULL OR "heightCm" > 0) AND ("weightKg" IS NULL OR "weightKg" > 0) AND
  ("temperatureC" IS NULL OR "temperatureC" > 0) AND ("bloodSugar" IS NULL OR "bloodSugar" > 0) AND
  ("painScore" IS NULL OR "painScore" BETWEEN 0 AND 10));

-- ---------- Signed prescriptions are never edited or deleted ----------
CREATE OR REPLACE FUNCTION setu_prescription_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'SIGNED' THEN
      RAISE EXCEPTION 'SETU_IMMUTABLE: signed prescription cannot be deleted' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'SIGNED' THEN
    -- Only marking it as superseded by a new version is allowed.
    IF NEW.status <> OLD.status OR NEW.complaints IS DISTINCT FROM OLD.complaints
       OR NEW.findings IS DISTINCT FROM OLD.findings OR NEW.diagnosis IS DISTINCT FROM OLD.diagnosis
       OR NEW.advice IS DISTINCT FROM OLD.advice OR NEW."clinicalNotes" IS DISTINCT FROM OLD."clinicalNotes"
       OR NEW."followUpDate" IS DISTINCT FROM OLD."followUpDate" OR NEW."signedAt" IS DISTINCT FROM OLD."signedAt"
       OR NEW."signedBy" IS DISTINCT FROM OLD."signedBy" OR NEW."patientId" <> OLD."patientId"
       OR NEW."doctorId" <> OLD."doctorId" OR NEW."encounterId" <> OLD."encounterId"
       OR (OLD."supersededAt" IS NOT NULL AND NEW."supersededAt" IS DISTINCT FROM OLD."supersededAt") THEN
      RAISE EXCEPTION 'SETU_IMMUTABLE: signed prescription cannot be edited' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER prescription_guard BEFORE UPDATE OR DELETE ON "Prescription"
  FOR EACH ROW EXECUTE FUNCTION setu_prescription_guard();

CREATE OR REPLACE FUNCTION setu_prescription_child_guard() RETURNS trigger AS $$
DECLARE parent_status text;
BEGIN
  SELECT status INTO parent_status FROM "Prescription"
    WHERE id = COALESCE(NEW."prescriptionId", OLD."prescriptionId");
  IF parent_status = 'SIGNED' THEN
    RAISE EXCEPTION 'SETU_IMMUTABLE: items of a signed prescription cannot change' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER prescription_item_guard BEFORE INSERT OR UPDATE OR DELETE ON "PrescriptionItem"
  FOR EACH ROW EXECUTE FUNCTION setu_prescription_child_guard();
CREATE TRIGGER prescription_lab_guard BEFORE INSERT OR UPDATE OR DELETE ON "PrescriptionLabOrder"
  FOR EACH ROW EXECUTE FUNCTION setu_prescription_child_guard();
ALTER TABLE "PrescriptionItem" ADD CONSTRAINT rx_item_duration CHECK ("durationDays" BETWEEN 1 AND 3650);

-- ---------- Billing ----------
ALTER TABLE "ServiceItem" ADD CONSTRAINT service_price CHECK ("pricePaise" >= 0);
ALTER TABLE "TaxRate" ADD CONSTRAINT tax_rate_range CHECK ("rateBp" BETWEEN 0 AND 10000);
ALTER TABLE "Charge" ADD CONSTRAINT charge_amounts
  CHECK (quantity > 0 AND "unitPricePaise" >= 0 AND "taxRateBp" BETWEEN 0 AND 10000);
ALTER TABLE "InvoiceLine" ADD CONSTRAINT line_amounts CHECK (
  quantity > 0 AND "unitPricePaise" >= 0 AND "discountPaise" >= 0 AND "discountPaise" <= "grossPaise"
  AND "taxableValuePaise" = "grossPaise" - "discountPaise"
  AND "totalPaise" = "taxableValuePaise" + "cgstPaise" + "sgstPaise" + "igstPaise");
ALTER TABLE "Invoice" ADD CONSTRAINT invoice_amounts CHECK (
  "subtotalPaise" >= 0 AND "discountPaise" >= 0 AND "taxPaise" >= 0 AND "totalPaise" >= 0
  AND "paidPaise" >= 0 AND "refundedPaise" >= 0 AND "creditedPaise" >= 0
  AND "refundedPaise" <= "paidPaise" AND "creditedPaise" <= "totalPaise"
  AND "totalPaise" = "subtotalPaise" - "discountPaise" + "taxPaise"
  AND "duePaise" = "totalPaise" - "creditedPaise" - "paidPaise" + "refundedPaise");
ALTER TABLE "Invoice" ADD CONSTRAINT invoice_final_number
  CHECK (status = 'DRAFT' OR number IS NOT NULL);
ALTER TABLE "Payment" ADD CONSTRAINT payment_positive CHECK ("amountPaise" > 0);
ALTER TABLE "Payment" ADD CONSTRAINT payment_reference
  CHECK (mode NOT IN ('UPI', 'CARD') OR (reference IS NOT NULL AND length(btrim(reference)) > 0));
ALTER TABLE "Refund" ADD CONSTRAINT refund_positive CHECK ("amountPaise" > 0);
ALTER TABLE "Refund" ADD CONSTRAINT refund_reference
  CHECK (mode NOT IN ('UPI', 'CARD') OR (reference IS NOT NULL AND length(btrim(reference)) > 0));
ALTER TABLE "CreditNote" ADD CONSTRAINT credit_positive CHECK ("amountPaise" > 0);
ALTER TABLE "CashClosing" ADD CONSTRAINT closing_difference
  CHECK ("differencePaise" = "countedCashPaise" - "systemCashPaise" AND "countedCashPaise" >= 0);

CREATE OR REPLACE FUNCTION setu_invoice_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'SETU_IMMUTABLE: final invoice cannot be deleted' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'FINAL' THEN
    IF NEW.status <> OLD.status OR NEW.number IS DISTINCT FROM OLD.number
       OR NEW."subtotalPaise" <> OLD."subtotalPaise" OR NEW."discountPaise" <> OLD."discountPaise"
       OR NEW."taxPaise" <> OLD."taxPaise" OR NEW."totalPaise" <> OLD."totalPaise"
       OR NEW."patientId" <> OLD."patientId" OR NEW."finalizedAt" IS DISTINCT FROM OLD."finalizedAt" THEN
      RAISE EXCEPTION 'SETU_IMMUTABLE: final invoice cannot be edited; use a credit note' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER invoice_guard BEFORE UPDATE OR DELETE ON "Invoice"
  FOR EACH ROW EXECUTE FUNCTION setu_invoice_guard();

CREATE OR REPLACE FUNCTION setu_invoice_line_guard() RETURNS trigger AS $$
DECLARE parent_status text;
BEGIN
  SELECT status INTO parent_status FROM "Invoice" WHERE id = COALESCE(NEW."invoiceId", OLD."invoiceId");
  IF parent_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'SETU_IMMUTABLE: lines of a final invoice cannot change' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER invoice_line_guard BEFORE INSERT OR UPDATE OR DELETE ON "InvoiceLine"
  FOR EACH ROW EXECUTE FUNCTION setu_invoice_line_guard();

-- ---------- Outbox ----------
ALTER TABLE "OutboxMessage" ADD CONSTRAINT outbox_phone CHECK ("toPhone" ~ '^\+[1-9][0-9]{7,14}$');
