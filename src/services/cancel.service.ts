import { prisma } from "../db/prisma";
import { ORDER_STATUS } from "../constants";
import { pushOutbox } from "../sync/outbox";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";

export async function cancelOrder(orderId: string, reason: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { bills: true },
  });

  if (!order) throw new Error("Order not found");

  const activeBill = order.bills.find(
    b => b.status === "UNPAID" || b.status === "PAID"
  );

  if (activeBill) {
    throw new Error("Order has active billing. Cancel bill first.");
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
      performedByUserId: getCurrentUserId(),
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