import { prisma } from "../db/prisma";
import { ORDER_STATUS } from "../constants";
import { pushOutbox } from "../sync/outbox";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";

export async function overrideCompleteOrder(
  orderId: string,
  reason: string
) {
  if (!reason || reason.trim().length < 5) {
    throw new Error("Override reason required");
  }

  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw new Error("Order not found");

  const updated = await prisma.order.update({
    where: { id: orderId },
    data: { status: ORDER_STATUS.COMPLETED },
  });

  await prisma.auditLog.create({
    data: {
      action: "OVERRIDE_COMPLETE",
      entityId: orderId,
      reason,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "ORDER",
    entityId: orderId,
    action: "OVERRIDE_COMPLETE",
    payload: updated,
  });

  return updated;
}