-- GLT crop details are collected at checkout and kept with the order.
ALTER TABLE "ProductBooking" ADD COLUMN "orderId" TEXT;
CREATE INDEX "ProductBooking_orderId_idx" ON "ProductBooking"("orderId");
ALTER TABLE "ProductBooking" ADD CONSTRAINT "ProductBooking_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
