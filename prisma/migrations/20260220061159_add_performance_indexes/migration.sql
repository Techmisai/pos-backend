-- CreateIndex
CREATE INDEX "KitchenItem_kitchenId_status_idx" ON "KitchenItem"("kitchenId", "status");

-- CreateIndex
CREATE INDEX "KitchenItem_orderItemId_idx" ON "KitchenItem"("orderItemId");

-- CreateIndex
CREATE INDEX "KitchenTicket_status_createdAt_idx" ON "KitchenTicket"("status", "createdAt");

-- CreateIndex
CREATE INDEX "KitchenTicket_orderId_status_idx" ON "KitchenTicket"("orderId", "status");

-- CreateIndex
CREATE INDEX "Order_createdAt_status_idx" ON "Order"("createdAt", "status");

-- CreateIndex
CREATE INDEX "Order_status_idx" ON "Order"("status");

-- CreateIndex
CREATE INDEX "Payment_createdAt_idx" ON "Payment"("createdAt");

-- CreateIndex
CREATE INDEX "Payment_billId_idx" ON "Payment"("billId");

-- CreateIndex
CREATE INDEX "Payment_mode_idx" ON "Payment"("mode");

-- CreateIndex
CREATE INDEX "Refund_createdAt_idx" ON "Refund"("createdAt");
