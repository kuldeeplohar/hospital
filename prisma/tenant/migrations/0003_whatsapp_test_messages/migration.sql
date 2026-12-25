-- CreateTable
CREATE TABLE "WhatsAppTestMessage" (
    "id" UUID NOT NULL,
    "phone" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "body" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppTestMessage_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "WhatsAppTestMessage_phone_createdAt_idx" ON "WhatsAppTestMessage"("phone", "createdAt");
