import { prisma } from "../db/prisma";

export async function setItemAvailability(
  menuItemId: string,
  isEnabled: boolean
) {
  return prisma.menuItem.update({
    where: { id: menuItemId },
    data: { isEnabled },
  });
}