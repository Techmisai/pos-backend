/*
  Warnings:

  - Added the required column `refundTotal` to the `DayClose` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "DayClose" ADD COLUMN     "refundTotal" INTEGER NOT NULL;
