-- CreateEnum
CREATE TYPE "PriceSource" AS ENUM ('NORMAL', 'PARCEL', 'PREMIUM');

-- DropIndex
DROP INDEX "OrderMerge_sourceOrderId_key";

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "priceSource" "PriceSource" NOT NULL DEFAULT 'NORMAL';
