-- CreateTable
CREATE TABLE "ExternalMenuMap" (
    "id" TEXT NOT NULL,
    "platform" "OrderSource" NOT NULL,
    "externalItemId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExternalMenuMap_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExternalMenuMap_platform_externalItemId_key" ON "ExternalMenuMap"("platform", "externalItemId");

-- AddForeignKey
ALTER TABLE "ExternalMenuMap" ADD CONSTRAINT "ExternalMenuMap_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
