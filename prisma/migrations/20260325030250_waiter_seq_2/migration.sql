/*
  Warnings:

  - You are about to drop the column `waiterSeq` on the `User` table. All the data in the column will be lost.
  - A unique constraint covering the columns `[role,sequence]` on the table `User` will be added. If there are existing duplicate values, this will fail.

*/
-- DropIndex
DROP INDEX "User_waiterSeq_key";

-- AlterTable
ALTER TABLE "User" DROP COLUMN "waiterSeq",
ADD COLUMN     "sequence" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "User_role_sequence_key" ON "User"("role", "sequence");
