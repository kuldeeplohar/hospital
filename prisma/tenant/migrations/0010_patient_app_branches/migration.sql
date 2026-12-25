-- CreateTable
CREATE TABLE "PatientLoginCode" (
    "id" UUID NOT NULL,
    "phone" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "consumedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PatientLoginCode_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "PatientAppSession" (
    "id" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PatientAppSession_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "StaffBranch" (
    "staffId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffBranch_pkey" PRIMARY KEY ("staffId","branchId")
);
-- CreateTable
CREATE TABLE "VideoRoom" (
    "id" UUID NOT NULL,
    "appointmentId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "roomName" TEXT NOT NULL,
    "doctorUrl" TEXT NOT NULL,
    "patientUrl" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VideoRoom_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "PatientLoginCode_phone_createdAt_idx" ON "PatientLoginCode"("phone", "createdAt");
-- CreateIndex
CREATE UNIQUE INDEX "PatientAppSession_tokenHash_key" ON "PatientAppSession"("tokenHash");
-- CreateIndex
CREATE INDEX "PatientAppSession_phone_idx" ON "PatientAppSession"("phone");
-- CreateIndex
CREATE INDEX "StaffBranch_branchId_idx" ON "StaffBranch"("branchId");
-- CreateIndex
CREATE UNIQUE INDEX "VideoRoom_appointmentId_key" ON "VideoRoom"("appointmentId");
-- CreateIndex
CREATE UNIQUE INDEX "VideoRoom_roomName_key" ON "VideoRoom"("roomName");

-- Hand-written rules (Phase 12)
ALTER TABLE "PatientLoginCode" ADD CONSTRAINT login_code_attempts CHECK (attempts BETWEEN 0 AND 20);
ALTER TABLE "PatientAppSession" ADD CONSTRAINT patient_session_expiry CHECK ("expiresAt" > "createdAt");
ALTER TABLE "StaffBranch" ADD CONSTRAINT staff_branch_staff_fkey FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE;
ALTER TABLE "StaffBranch" ADD CONSTRAINT staff_branch_branch_fkey FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT;
ALTER TABLE "VideoRoom" ADD CONSTRAINT video_room_provider CHECK (provider IN ('mock', 'jitsi'));
