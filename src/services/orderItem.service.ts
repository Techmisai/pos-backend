import { prisma } from "../db/prisma";
import { ORDER_STATUS } from "../constants";
import { pushOutbox } from "../sync/outbox";

type AddItemInput = {
  orderId: string;
  menuItemId: string;
  qty: number;
  price: number;
};

export async function addItemToOrder(input: AddItemInput) {
  const order = await prisma.order.findUnique({
    where: { id: input.orderId },
  });

  if (!order) {
    throw new Error("Order not found");
  }

  if (
    order.status === ORDER_STATUS.COMPLETED ||
    order.status === ORDER_STATUS.CANCELLED
  ) {
    throw new Error("Cannot add items to completed/cancelled order");
  }

  const existing = await prisma.orderItem.findFirst({
    where: {
      orderId: input.orderId,
      menuItemId: input.menuItemId,
    },
  });

  let item;

  if (existing) {
    item = await prisma.orderItem.update({
      where: { id: existing.id },
      data: {
        qty: existing.qty + input.qty,
      },
    });

    await pushOutbox({
      entityType: "ORDER_ITEM",
      entityId: item.id,
      action: "UPDATE",
      payload: item,
    });
  }
  else {
    item = await prisma.orderItem.create({
      data: {
        orderId: input.orderId,
        menuItemId: input.menuItemId,
        qty: input.qty,
        price: input.price,
      },
    });

    await pushOutbox({
      entityType: "ORDER_ITEM",
      entityId: item.id,
      action: "CREATE",
      payload: item,
    });
  }

  return item;
}