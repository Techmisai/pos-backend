/*
  Warnings:

  - A unique constraint covering the columns `[sourceOrderId]` on the table `OrderMerge` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateIndex
CREATE UNIQUE INDEX "OrderMerge_sourceOrderId_key" ON "OrderMerge"("sourceOrderId");
