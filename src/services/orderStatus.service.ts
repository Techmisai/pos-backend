import { prisma } from "../db/prisma";
import { ORDER_STATUS, OrderStatus } from "../constants";
import { pushOutbox } from "../sync/outbox";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";

export async function updateOrderStatus(
  orderId: string,
  nextStatus: OrderStatus
) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
  });

  if (!order) {
    throw new Error("Order not found");
  }

  const currentStatus = order.status as OrderStatus;

  const isExternalDeliveryFastComplete =
    order.orderType === "DELIVERY" &&
    order.externalOrderId !== null &&
    currentStatus === ORDER_STATUS.CREATED &&
    nextStatus === ORDER_STATUS.COMPLETED;

  const activeBill = await prisma.bill.findFirst({
    where: {
      orderId,
      status: { in: ["UNPAID", "PAID"] },
    },
    select: { id: true },
  });

  if (activeBill) {
    if (
      currentStatus === ORDER_STATUS.READY &&
      nextStatus !== ORDER_STATUS.COMPLETED
    ) {
      throw new Error("Order locked because billing is active");
    }
  }

  const validFlow: Record<OrderStatus, OrderStatus[]> = {
    [ORDER_STATUS.CREATED]: [ORDER_STATUS.PREPARING],
    [ORDER_STATUS.PREPARING]: [ORDER_STATUS.READY],
    [ORDER_STATUS.READY]: [ORDER_STATUS.COMPLETED],
    [ORDER_STATUS.BILLING]: [],
    [ORDER_STATUS.COMPLETED]: [],
    [ORDER_STATUS.CANCELLED]: [],
    [ORDER_STATUS.MERGED]: [],
  };

  const allowedNext = validFlow[currentStatus];

  if (!isExternalDeliveryFastComplete && !allowedNext.includes(nextStatus)) {
    throw new Error(
      `Invalid status transition from ${currentStatus} to ${nextStatus}`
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