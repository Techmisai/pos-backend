/*
  Warnings:

  - Added the required column `seq` to the `KitchenTicket` table without a default value. This is not possible if the table is not empty.

*/
-- DropIndex
DROP INDEX "KitchenTicket_orderId_key";

-- AlterTable
ALTER TABLE "KitchenTicket" ADD COLUMN     "seq" INTEGER NOT NULL;
