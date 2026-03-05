-- CreateTable
CREATE TABLE "OrderMapping" (
    "id" TEXT NOT NULL,
    "dineInOrderId" TEXT NOT NULL,
    "parcelOrderId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderMapping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrderMapping_dineInOrderId_key" ON "OrderMapping"("dineInOrderId");

-- AddForeignKey
ALTER TABLE "OrderMapping" ADD CONSTRAINT "OrderMapping_dineInOrderId_fkey" FOREIGN KEY ("dineInOrderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderMapping" ADD CONSTRAINT "OrderMapping_parcelOrderId_fkey" FOREIGN KEY ("parcelOrderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
