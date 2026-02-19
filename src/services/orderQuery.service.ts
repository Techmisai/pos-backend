import { prisma } from "../db/prisma";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";
import { pushOutbox } from "../sync/outbox";

export async function getOrderWithBill(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: {
        include: {
          menuItem: true,
        },
      },
      bills: {
        where: { status: { not: "CANCELLED" } },
        orderBy: { createdAt: "desc" },
        take: 1,
        include: {
          addons: {
            include: {
              type: true,
            },
          },
          payments: true,
        },
      },
      mergedInto: {
        include: {
          targetOrder: true,
        },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  if (!order) {
    throw new Error("Order not found");
  }

  const mergedIntoId =
    order.mergedInto.length > 0
      ? order.mergedInto[0].targetOrderId
      : null;

  return {
    order: {
      ...order,
      mergedInto: mergedIntoId,
    },
    items: order.items,
    bill: order.bills[0] ?? null,
  };
}

export async function completeDeliveryOrder(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
  });

  if (!order) {
    throw new Error("Order not found");
  }

  if (order.orderType !== "DELIVERY") {
    throw new Error("Not a delivery order");
  }

  if (order.isDeliveryOrderCompleted) {
    return order;
  }

  const updated = await prisma.order.update({
    where: { id: orderId },
    data: {
      isDeliveryOrderCompleted: true,
      status: "COMPLETED",
    },
  });

  await prisma.auditLog.create({
    data: {
      action: "COMPLETE_DELIVERY_ORDER",
      entityId: updated.id,
      reason: `Delivery order completed`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "COMPLETE_DELIVERY_ORDER",
    entityId: orderId,
    action: "COMPLETE_DELIVERY",
    payload: updated,
  });

  return updated;
}