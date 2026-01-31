import { prisma } from "../db/prisma";
import { pushOutbox } from "../sync/outbox";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";

export type ExternalPlatform = "SWIGGY" | "ZOMATO";

/* ───────── SAVE / UPDATE EXTERNAL MENU MAPPING ───────── */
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

  /* ─── AUDIT LOG ─── */
  await prisma.auditLog.create({
    data: {
      action: "UPDATE_EXTERNAL_MENU_MAPPING",
      entityId: menuItem.id,
      reason: `External menu mapping updated for ${platform} | Item: ${menuItem.name} | External IDs: ${externalItemIds.join(
        ", "
      )}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  /* ─── SYNC OUTBOX ─── */
  await pushOutbox({
    entityType: "MENU_ITEM",
    entityId: menuItem.id,
    action: "UPDATE_EXTERNAL_MAPPING",
    payload: {
      menuItemId,
      platform,
      externalItemIds,
    },
  });

  return { success: true };
}

/* ───────── LIST EXTERNAL MENU MAPPINGS ───────── */
export async function getExternalMenuMappings() {
  return prisma.externalMenuMap.findMany({
    orderBy: { createdAt: "asc" },
  });
}