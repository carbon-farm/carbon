-- Expert voice message on a case, and booking-type products (GLT) with a member booking form.
ALTER TYPE "CaseEventKind" ADD VALUE 'EXPERT_VOICE';

ALTER TABLE "CaseEvent" ADD COLUMN "mediaUrl" TEXT;

ALTER TABLE "Product" ADD COLUMN "requiresBookingDetails" BOOLEAN NOT NULL DEFAULT false;

CREATE TYPE "BookingMode" AS ENUM ('EXISTING_CROP', 'PLANNING');

CREATE TABLE "ProductBooking" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "mode" "BookingMode" NOT NULL,
    "cropName" TEXT,
    "cropAge" TEXT,
    "variety" TEXT,
    "extent" TEXT,
    "note" TEXT,
    "photoUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductBooking_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProductBooking_userId_idx" ON "ProductBooking"("userId");
CREATE INDEX "ProductBooking_productId_idx" ON "ProductBooking"("productId");
CREATE INDEX "ProductBooking_createdAt_idx" ON "ProductBooking"("createdAt");

ALTER TABLE "ProductBooking" ADD CONSTRAINT "ProductBooking_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductBooking" ADD CONSTRAINT "ProductBooking_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
