/*
  Warnings:

  - A unique constraint covering the columns `[date]` on the table `DayClose` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateIndex
CREATE UNIQUE INDEX "DayClose_date_key" ON "DayClose"("date");
