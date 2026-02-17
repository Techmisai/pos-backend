-- CreateTable
CREATE TABLE "AddonType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AddonType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillAddon" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "typeId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "amount" INTEGER NOT NULL,

    CONSTRAINT "BillAddon_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "BillAddon" ADD CONSTRAINT "BillAddon_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillAddon" ADD CONSTRAINT "BillAddon_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "AddonType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
