import { prisma } from "../db/prisma";
import { pushOutbox } from "../sync/outbox";

export async function createBillFromOrder(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
  });

  if (!order) throw new Error("Order not found");

  if (order.status !== "CREATED") {
    throw new Error("Order already billed or closed");
  }

  const existing = await prisma.bill.findFirst({
    where: {
      orderId,
      status: { in: ["UNPAID", "PAID"] },
    },
  });

  if (existing) {
    throw new Error("Bill already exists for this order");
  }

  const items = await prisma.orderItem.findMany({
    where: { orderId },
  });

  if (items.length === 0) {
    throw new Error("No items in order");
  }

  const total = items.reduce((sum, i) => sum + i.qty * i.price, 0);

  const bill = await prisma.$transaction(async (tx) => {
    const b = await tx.bill.create({
      data: {
        orderId,
        total,
        status: "UNPAID",
      },
    });

    await tx.order.update({
      where: { id: orderId },
      data: { status: "BILLED" },
    });

    return b;
  });

  await pushOutbox({
    entityType: "BILL",
    entityId: bill.id,
    action: "CREATE",
    payload: bill,
  });

  return bill;
}

export async function cancelBill(billId: string, reason: string) {
  const bill = await prisma.bill.findUnique({
    where: { id: billId },
    include: { payments: true },
  });

  if (!bill) throw new Error("Bill not found");

  const refundedAmount = bill.payments.reduce((s, p) => s + p.amount, 0);

  if (refundedAmount > 0) {
    await prisma.payment.create({
      data: {
        billId,
        amount: -refundedAmount,
        mode: "REFUND",
      },
    });
  }

  const cancelled = await prisma.bill.update({
    where: { id: billId },
    data: { status: "CANCELLED" },
  });

  await prisma.auditLog.create({
    data: {
      action: "CANCEL_BILL",
      entityId: billId,
      reason,
    },
  });

  await pushOutbox({
    entityType: "BILL",
    entityId: billId,
    action: "CANCEL",
    payload: cancelled,
  });

  return cancelled;
}