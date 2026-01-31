import { prisma } from "../db/prisma";
import { ORDER_STATUS } from "../constants";
import { pushOutbox } from "../sync/outbox";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";

export async function updateOrderStatus(
  orderId: string,
  nextStatus: string
) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
  });

  if (!order) {
    throw new Error("Order not found");
  }

  const isExternalDeliveryFastComplete =
    order.orderType === "DELIVERY" &&
    order.externalOrderId !== null &&
    order.status === ORDER_STATUS.CREATED &&
    nextStatus === ORDER_STATUS.COMPLETED;

  const validFlow: Record<string, string[]> = {
    [ORDER_STATUS.CREATED]: [ORDER_STATUS.PREPARING],
    [ORDER_STATUS.PREPARING]: [ORDER_STATUS.READY],
    [ORDER_STATUS.READY]: [ORDER_STATUS.COMPLETED],
  };

  const allowedNext = validFlow[order.status] || [];

  if (!isExternalDeliveryFastComplete && !allowedNext.includes(nextStatus)) {
    throw new Error(
      `Invalid status transition from ${order.status} to ${nextStatus}`
    );
  }

  const updated = await prisma.order.update({
    where: { id: orderId },
    data: { status: nextStatus },
  });

  if (
    updated.orderType === "DINE_IN" &&
    nextStatus === ORDER_STATUS.COMPLETED &&
    updated.tableNo
  ) {
    await prisma.table.updateMany({
      where: {
        name: updated.tableNo,
        status: { not: "MAINTENANCE" },
      },
      data: { status: "FREE" },
    });
  }

  await prisma.auditLog.create({
    data: {
      action: "UPDATE_ORDER_STATUS",
      entityId: updated.id,
      reason: `Order status changed to ${nextStatus}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "ORDER",
    entityId: orderId,
    action: "STATUS_CHANGE",
    payload: updated,
  });

  return updated;
}