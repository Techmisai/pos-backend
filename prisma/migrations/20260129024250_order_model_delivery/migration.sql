/*
  Warnings:

  - A unique constraint covering the columns `[source,externalOrderId]` on the table `Order` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "OrderSource" AS ENUM ('POS', 'SWIGGY', 'ZOMATO');

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "externalOrderId" TEXT,
ADD COLUMN     "isDeliveryOrderCompleted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "source" "OrderSource" NOT NULL DEFAULT 'POS';

-- CreateIndex
CREATE UNIQUE INDEX "Order_source_externalOrderId_key" ON "Order"("source", "externalOrderId");
