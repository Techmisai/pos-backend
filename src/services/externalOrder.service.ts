import { prisma } from "../db/prisma";
import { ORDER_STATUS } from "../constants";
import { pushOutbox } from "../sync/outbox";
import { getNextOrderSequence } from "../utils/getNextOrderSequence";

type ExternalOrderItem = {
  externalItemId: string;
  qty: number;
  price: number;
};

type CreateExternalOrderInput = {
  source: "SWIGGY" | "ZOMATO";
  externalOrderId: string;
  items: ExternalOrderItem[];
};

export async function createExternalOrder(
  input: CreateExternalOrderInput
) {
  const { source, externalOrderId, items } = input;

  return await prisma.$transaction(async (tx) => {
    const existing = await tx.order.findFirst({
      where: { source, externalOrderId },
    });

    if (existing) {
      return existing;
    }

    const mappings = new Map<string, string>();

    for (const item of items) {
      const map = await tx.externalMenuMap.findUnique({
        where: {
          platform_externalItemId: {
            platform: source,
            externalItemId: item.externalItemId,
          },
        },
      });

      if (!map) {
        throw new Error(
          `Unmapped external item: ${item.externalItemId}`
        );
      }

      mappings.set(item.externalItemId, map.menuItemId);
    }

    const sequence = await getNextOrderSequence(tx);

    const order = await tx.order.create({
      data: {
        orderType: "DELIVERY",
        status: ORDER_STATUS.CREATED,
        source,
        externalOrderId,
        sequence,
      },
    });

    for (const item of items) {
      await tx.orderItem.create({
        data: {
          orderId: order.id,
          menuItemId: mappings.get(item.externalItemId)!,
          qty: item.qty,
          price: item.price,
        },
      });
    }

    await pushOutbox({
      entityType: "ORDER",
      entityId: order.id,
      action: "CREATE",
      payload: order,
    });

    return order;
  });
}