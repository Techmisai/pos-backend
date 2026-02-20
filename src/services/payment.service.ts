import { prisma } from "../db/prisma";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";
import { pushOutbox } from "../sync/outbox";

export async function addPayment(
  billId: string,
  amount: number,
  mode: string
) {
  if (amount <= 0) {
    throw new Error("Invalid payment amount");
  }

  const bill = await prisma.bill.findUnique({
    where: { id: billId },
    include: { payments: true },
  });

  if (!bill) throw new Error("Bill not found");

  const paidSoFar = bill.payments.reduce((s, p) => s + p.amount, 0);
  const newTotalPaid = paidSoFar + amount;

  const status = newTotalPaid >= bill.total ? "PAID" : "UNPAID";

  const order = await prisma.order.findUnique({
    where: { id: bill.orderId },
    select: { status: true },
  });

  if (
    !order ||
    order.status === "CANCELLED" ||
    order.status === "COMPLETED" ||
    order.status === "MERGED"
  ) {
    throw new Error("Order is closed. Cannot accept payment.");
  }

  const payment = await prisma.payment.create({
    data: { billId, amount, mode: mode.trim() },
  });

  await prisma.bill.update({
    where: { id: billId },
    data: { status },
  });

  if (status === "PAID") {
    const order = await prisma.order.findUnique({
      where: { id: bill.orderId },
    });

    if (order && order.status !== "COMPLETED") {
      await prisma.order.update({
        where: { id: order.id },
        data: { status: "COMPLETED" },
      });

      await pushOutbox({
        entityType: "ORDER",
        entityId: order.id,
        action: "COMPLETE",
        payload: { status: "COMPLETED" },
      });
    }

    if (order?.orderType === "DINE_IN" && order.tableNo) {
      await prisma.table.updateMany({
        where: {
          name: order.tableNo,
          status: { not: "MAINTENANCE" },
        },
        data: { status: "FREE" },
      });
    }
  }

  await prisma.auditLog.create({
    data: {
      action: "CREATE_PAYMENT",
      entityId: payment.id,
      reason: `Payment of ${amount} added`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "PAYMENT",
    entityId: payment.id,
    action: "CREATE",
    payload: payment,
  });

  return payment;
}