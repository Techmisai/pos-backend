import { prisma } from "../db/prisma";
import { ORDER_STATUS } from "../constants";
import { pushOutbox } from "../sync/outbox";

export async function cancelOrder(
  orderId: string,
  reason: string,
  opts?: { system?: boolean; performedByUserId?: string | null }
) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { bills: true },
  });

  if (!order) throw new Error("Order not found");

  const isSystem = opts?.system === true;

  if (!isSystem) {
    const activeBill = order.bills.find(
      b => b.status === "UNPAID" || b.status === "PAID"
    );

    if (activeBill) {
      throw new Error("Order has active billing. Cancel bill first.");
    }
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
      action: isSystem ? "AUTO_CANCEL_ORDER" : "CANCEL_ORDER",
      entityId: orderId,
      reason,
      performedByUserId: opts?.performedByUserId ?? null,
    },
  });

  await pushOutbox({
    entityType: "ORDER",
    entityId: orderId,
    action: isSystem ? "AUTO_CANCEL" : "CANCEL",
    payload: cancelled,
  });

  return cancelled;
}