import { prisma } from "../db/prisma";
import { ORDER_STATUS } from "../constants";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";

type AddItemInput = {
  orderId: string;
  menuItemId: string;
  qty: number;
  price: number;
  isParcelOrigin?: boolean;
  priceSource?: "NORMAL" | "PARCEL" | "PREMIUM" | "SELF_SERVICE";
};

export async function addItemToOrder(input: AddItemInput) {
  const order = await prisma.order.findUnique({
    where: { id: input.orderId },
  });

  if (!order) {
    throw new Error("Order not found");
  }

  if (
    order.status === ORDER_STATUS.BILLING ||
    order.status === ORDER_STATUS.COMPLETED ||
    order.status === ORDER_STATUS.CANCELLED ||
    order.status === ORDER_STATUS.MERGED
  ) {
    throw new Error("Cannot add items to completed/cancelled order");
  }

  if (input.qty <= 0) {
    throw new Error("Invalid quantity");
  }

  if (input.price < 0) {
    throw new Error("Invalid price");
  }

  const item = await prisma.orderItem.create({
    data: {
      orderId: input.orderId,
      menuItemId: input.menuItemId,
      customName: "",
      qty: input.qty,
      price: input.price,
      isParcelOrigin: Boolean(input.isParcelOrigin),
      priceSource: input.priceSource ?? "NORMAL",
    },
  });

  await prisma.auditLog.create({
    data: {
      action: "CREATE_ORDER_ITEM",
      entityId: item.id,
      reason: `Order item added | orderId=${order.id} | menuItemId=${input.menuItemId} | qty=${input.qty} | price=${input.price} | parcel=${Boolean(input.isParcelOrigin)} | source=${input.priceSource ?? "NORMAL"}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  return item;
}

type UpdateItemQtyInput = {
  orderItemId: string;
  delta: number;
};

export async function updateOrderItemQty(input: UpdateItemQtyInput) {
  const item = await prisma.orderItem.findUnique({
    where: { id: input.orderItemId },
    include: { order: true },
  });

  if (!item) throw new Error("Order item not found");

  if (
    item.order.status === ORDER_STATUS.BILLING ||
    item.order.status === ORDER_STATUS.COMPLETED ||
    item.order.status === ORDER_STATUS.CANCELLED ||
    item.order.status === ORDER_STATUS.MERGED
  ) {
    throw new Error("Cannot modify completed/cancelled order");
  }

  const cookedAgg = await prisma.kitchenItem.aggregate({
    where: {
      orderItemId: item.id,
      status: { not: "CANCELLED" },
    },
    _sum: { qty: true },
  });

  const cookedQty = cookedAgg._sum.qty ?? 0;

  const newQty = item.qty + input.delta;

  if (newQty < cookedQty) {
    throw new Error("Cannot reduce below prepared quantity");
  }

  if (newQty <= 0) {
    if (cookedQty > 0) {
      const lastTicket = await prisma.kitchenTicket.findFirst({
        where: { orderId: item.orderId },
        orderBy: { seq: "desc" },
      });

      if (!lastTicket) {
        throw new Error("No kitchen ticket found for cancellation");
      }

      await prisma.kitchenItem.create({
        data: {
          kitchenId: lastTicket.id,
          orderItemId: item.id,
          qty: item.qty - cookedQty,
          status: "CANCELLED",
        },
      });

      await prisma.orderItem.update({
        where: { id: item.id },
        data: { qty: cookedQty },
      });

      await prisma.auditLog.create({
        data: {
          action: "CANCEL_REMAINING_ORDER_ITEM",
          entityId: item.id,
          reason: `Remaining quantity cancelled | orderId=${item.orderId}`,
          performedByUserId: getCurrentUserId(),
        },
      });

      return { cancelledRemaining: true };
    }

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
    data: { qty: { increment: input.delta } },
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