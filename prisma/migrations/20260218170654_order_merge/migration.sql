-- CreateTable
CREATE TABLE "OrderMerge" (
    "id" TEXT NOT NULL,
    "sourceOrderId" TEXT NOT NULL,
    "targetOrderId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderMerge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderMerge_sourceOrderId_idx" ON "OrderMerge"("sourceOrderId");

-- CreateIndex
CREATE INDEX "OrderMerge_targetOrderId_idx" ON "OrderMerge"("targetOrderId");

-- AddForeignKey
ALTER TABLE "OrderMerge" ADD CONSTRAINT "OrderMerge_sourceOrderId_fkey" FOREIGN KEY ("sourceOrderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderMerge" ADD CONSTRAINT "OrderMerge_targetOrderId_fkey" FOREIGN KEY ("targetOrderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
