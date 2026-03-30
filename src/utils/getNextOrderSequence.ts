import { prisma } from "../db/prisma";
import { Prisma } from "@prisma/client";

/**
 * Works with both prisma client and transaction client
 */
export async function getNextOrderSequence(
  tx: Prisma.TransactionClient | typeof prisma = prisma
) {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const endOfDay = new Date();
  endOfDay.setHours(23, 59, 59, 999);

  const lastOrderToday = await tx.order.findFirst({
    where: {
      createdAt: {
        gte: startOfDay,
        lte: endOfDay,
      },
    },
    orderBy: {
      sequence: "desc",
    },
    select: {
      sequence: true,
    },
  });

  return (lastOrderToday?.sequence ?? 0) + 1;
}