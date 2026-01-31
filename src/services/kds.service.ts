import { prisma } from "../db/prisma";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";

export async function setItemAvailability(
  menuItemId: string,
  isEnabled: boolean
) {
  const item = await prisma.menuItem.update({
    where: { id: menuItemId },
    data: { isEnabled },
  });

  await prisma.auditLog.create({
    data: {
      action: isEnabled
        ? "ENABLE_MENU_ITEM"
        : "DISABLE_MENU_ITEM",
      entityId: item.id,
      reason: isEnabled
        ? `Menu item enabled: ${item.name}`
        : `Menu item disabled: ${item.name}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  return item;
}