-- DropIndex
DROP INDEX "OrderItem_orderId_menuItemId_key";

-- CreateIndex
CREATE INDEX "OrderItem_orderId_idx" ON "OrderItem"("orderId");
