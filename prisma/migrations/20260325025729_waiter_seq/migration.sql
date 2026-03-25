/*
  Warnings:

  - A unique constraint covering the columns `[waiterSeq]` on the table `User` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "User" ADD COLUMN     "waiterSeq" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "User_waiterSeq_key" ON "User"("waiterSeq");
