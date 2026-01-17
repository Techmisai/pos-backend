import { prisma } from "../db/prisma";
import { ORDER_STATUS } from "../constants";
import { pushOutbox } from "../sync/outbox";

export async function cancelOrder(orderId: string, reason: string) {
  // if (!reason || reason.trim().length < 5) {
  //   throw new Error("Cancellation reason required");
  // }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { bills: true },
  });

  if (!order) throw new Error("Order not found");

  if (order.bills.length > 0) {
    throw new Error("Order has billing. Cancel bill instead.");
  }

  const cancelled = await prisma.order.update({
    where: { id: orderId },
    data: { status: ORDER_STATUS.CANCELLED },
  });

  if (cancelled.orderType === "DINE_IN" && cancelled.tableNo) {
    await prisma.table.updateMany({
      where: {
        name: cancelled.tableNo,
        status: { not: "MAINTENANCE" },
      },
      data: { status: "FREE" },
    });
  }

  await prisma.auditLog.create({
    data: {
      action: "CANCEL_ORDER",
      entityId: orderId,
      reason,
    },
  });

  await pushOutbox({
    entityType: "ORDER",
    entityId: orderId,
    action: "CANCEL",
    payload: cancelled,
  });

  return cancelled;
}