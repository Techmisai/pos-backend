/*
  Warnings:

  - Made the column `gstAmount` on table `Bill` required. This step will fail if there are existing NULL values in that column.
  - Made the column `gstRate` on table `Bill` required. This step will fail if there are existing NULL values in that column.
  - Made the column `subtotal` on table `Bill` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterTable
ALTER TABLE "Bill" ALTER COLUMN "gstAmount" SET NOT NULL,
ALTER COLUMN "gstRate" SET NOT NULL,
ALTER COLUMN "subtotal" SET NOT NULL;
