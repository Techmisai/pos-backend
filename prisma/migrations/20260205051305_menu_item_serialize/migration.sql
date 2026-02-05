/*
  Warnings:

  - A unique constraint covering the columns `[serialNo]` on the table `MenuItem` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `serialNo` to the `MenuItem` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "serialNo" INTEGER NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "MenuItem_serialNo_key" ON "MenuItem"("serialNo");
