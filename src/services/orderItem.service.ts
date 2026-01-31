import { prisma } from "../db/prisma";
import { ORDER_STATUS } from "../constants";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";

type AddItemInput = {
  orderId: string;
  menuItemId: string;
  qty: number;
  price: number;
};

type UpdateItemQtyInput = {
  orderItemId: string;
  delta: number;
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

    await prisma.auditLog.create({
      data: {
        action: "UPDATE_ORDER_ITEM_QTY",
        entityId: item.id,
        reason: `Order item quantity increased | orderId=${order.id} | menuItemId=${input.menuItemId} | +${input.qty}`,
        performedByUserId: getCurrentUserId(),
      },
    });
  } else {
    item = await prisma.orderItem.create({
      data: {
        orderId: input.orderId,
        menuItemId: input.menuItemId,
        qty: input.qty,
        price: input.price,
      },
    });

    await prisma.auditLog.create({
      data: {
        action: "CREATE_ORDER_ITEM",
        entityId: item.id,
        reason: `Order item added | orderId=${order.id} | menuItemId=${input.menuItemId} | qty=${input.qty}`,
        performedByUserId: getCurrentUserId(),
      },
    });
  }

  return item;
}

export async function updateOrderItemQty(input: UpdateItemQtyInput) {
  const item = await prisma.orderItem.findUnique({
    where: { id: input.orderItemId },
    include: { order: true },
  });

  if (!item) throw new Error("Order item not found");

  if (
    item.order.status === ORDER_STATUS.COMPLETED ||
    item.order.status === ORDER_STATUS.CANCELLED
  ) {
    throw new Error("Cannot modify completed/cancelled order");
  }

  const newQty = item.qty + input.delta;

  if (newQty <= 0) {
    await prisma.orderItem.delete({
      where: { id: item.id },
    });

    await prisma.auditLog.create({
      data: {
        action: "DELETE_ORDER_ITEM",
        entityId: item.id,
        reason: `Order item removed | orderId=${item.orderId} | delta=${input.delta}`,
        performedByUserId: getCurrentUserId(),
      },
    });

    return { removed: true };
  }

  const updated = await prisma.orderItem.update({
    where: { id: item.id },
    data: { qty: newQty },
  });

  await prisma.auditLog.create({
    data: {
      action: "UPDATE_ORDER_ITEM_QTY",
      entityId: updated.id,
      reason: `Order item quantity updated | orderId=${item.orderId} | delta=${input.delta} | newQty=${newQty}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  return updated;
}