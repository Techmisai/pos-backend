import { prisma } from "../db/prisma";

export type ExternalPlatform = "SWIGGY" | "ZOMATO";

export async function saveExternalMenuMapping(input: {
  menuItemId: string;
  platform: ExternalPlatform;
  externalItemIds: string[];
}) {
  const { menuItemId, platform, externalItemIds } = input;

  const menuItem = await prisma.menuItem.findUnique({
    where: { id: menuItemId },
  });

  if (!menuItem) {
    throw new Error("Menu item not found");
  }

  await prisma.$transaction([
    prisma.externalMenuMap.deleteMany({
      where: {
        menuItemId,
        platform,
      },
    }),

    prisma.externalMenuMap.createMany({
      data: externalItemIds.map((externalItemId) => ({
        menuItemId,
        platform,
        externalItemId,
      })),
      skipDuplicates: true,
    }),
  ]);

  return { success: true };
}

export async function getExternalMenuMappings() {
  return prisma.externalMenuMap.findMany({
    orderBy: { createdAt: "asc" },
  });
}