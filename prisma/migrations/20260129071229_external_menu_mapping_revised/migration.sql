/*
  Warnings:

  - Changed the type of `platform` on the `ExternalMenuMap` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.

*/
-- CreateEnum
CREATE TYPE "ExternalPlatform" AS ENUM ('SWIGGY', 'ZOMATO');

-- AlterTable
ALTER TABLE "ExternalMenuMap" DROP COLUMN "platform",
ADD COLUMN     "platform" "ExternalPlatform" NOT NULL;

-- CreateIndex
CREATE INDEX "ExternalMenuMap_menuItemId_idx" ON "ExternalMenuMap"("menuItemId");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalMenuMap_platform_externalItemId_key" ON "ExternalMenuMap"("platform", "externalItemId");
