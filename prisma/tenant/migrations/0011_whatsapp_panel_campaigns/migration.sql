-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'QUEUED', 'SENDING', 'DONE', 'CANCELLED');
-- CreateEnum
CREATE TYPE "CampaignBatchStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'UNCERTAIN', 'SKIPPED');
-- AlterTable
ALTER TABLE "OutboxMessage" ADD COLUMN     "costCentiPaise" INTEGER;
-- CreateTable
CREATE TABLE "WhatsAppCampaign" (
    "id" UUID NOT NULL,
    "branchId" UUID,
    "name" TEXT NOT NULL,
    "providerTemplateId" TEXT NOT NULL,
    "templateName" TEXT NOT NULL,
    "templateLanguage" TEXT NOT NULL,
    "templateCategory" TEXT NOT NULL,
    "templateBody" TEXT NOT NULL,
    "bodyParams" JSONB NOT NULL DEFAULT '[]',
    "audience" JSONB NOT NULL DEFAULT '{}',
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "scheduledAt" TIMESTAMP(3),
    "recipientCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "queuedCount" INTEGER NOT NULL DEFAULT 0,
    "unqueuedCount" INTEGER NOT NULL DEFAULT 0,
    "costCentiPaise" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "WhatsAppCampaign_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "WhatsAppCampaignRecipient" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "patientId" UUID,
    "phone" TEXT NOT NULL,
    "batchNo" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppCampaignRecipient_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "WhatsAppCampaignBatch" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "batchNo" INTEGER NOT NULL,
    "status" "CampaignBatchStatus" NOT NULL DEFAULT 'PENDING',
    "contactCount" INTEGER NOT NULL,
    "queued" INTEGER,
    "unqueued" INTEGER,
    "costCentiPaise" INTEGER,
    "providerRef" TEXT,
    "errorCode" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppCampaignBatch_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "WhatsAppCampaign_status_scheduledAt_idx" ON "WhatsAppCampaign"("status", "scheduledAt");
-- CreateIndex
CREATE INDEX "WhatsAppCampaignRecipient_campaignId_batchNo_idx" ON "WhatsAppCampaignRecipient"("campaignId", "batchNo");
-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppCampaignRecipient_campaignId_phone_key" ON "WhatsAppCampaignRecipient"("campaignId", "phone");
-- CreateIndex
CREATE INDEX "WhatsAppCampaignBatch_status_nextAttemptAt_idx" ON "WhatsAppCampaignBatch"("status", "nextAttemptAt");
-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppCampaignBatch_campaignId_batchNo_key" ON "WhatsAppCampaignBatch"("campaignId", "batchNo");
-- AddForeignKey
ALTER TABLE "WhatsAppCampaignRecipient" ADD CONSTRAINT "WhatsAppCampaignRecipient_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "WhatsAppCampaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "WhatsAppCampaignBatch" ADD CONSTRAINT "WhatsAppCampaignBatch_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "WhatsAppCampaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Hand-written guards
ALTER TABLE "OutboxMessage" ADD CONSTRAINT "outbox_cost_nonnegative" CHECK ("costCentiPaise" IS NULL OR "costCentiPaise" >= 0);
ALTER TABLE "WhatsAppCampaign" ADD CONSTRAINT "campaign_counts_valid" CHECK (
  length(trim("name")) > 0 AND "recipientCount" >= 0 AND "skippedCount" >= 0 AND "queuedCount" >= 0
  AND "unqueuedCount" >= 0 AND "costCentiPaise" >= 0 AND jsonb_typeof("bodyParams") = 'array'
);
ALTER TABLE "WhatsAppCampaign" ADD CONSTRAINT "campaign_no_auth_templates" CHECK (upper("templateCategory") <> 'AUTHENTICATION');
ALTER TABLE "WhatsAppCampaignRecipient" ADD CONSTRAINT "campaign_recipient_valid" CHECK (
  "phone" ~ '^\+[1-9][0-9]{7,14}$' AND "batchNo" >= 1 AND "status" IN ('PENDING', 'SUBMITTED', 'SKIPPED')
);
ALTER TABLE "WhatsAppCampaignBatch" ADD CONSTRAINT "campaign_batch_valid" CHECK (
  "batchNo" >= 1 AND "contactCount" BETWEEN 1 AND 100 AND "attempts" >= 0
  AND ("queued" IS NULL OR "queued" >= 0) AND ("unqueued" IS NULL OR "unqueued" >= 0)
  AND ("costCentiPaise" IS NULL OR "costCentiPaise" >= 0)
);
