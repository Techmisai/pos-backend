import { prisma } from "../db/prisma";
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

  const status =
    newTotalPaid >= bill.total ? "PAID" : "PARTIAL";

  const payment = await prisma.payment.create({
    data: { billId, amount, mode: mode.trim() },
  });

  await prisma.bill.update({
    where: { id: billId },
    data: { status },
  });

  await pushOutbox({
    entityType: "PAYMENT",
    entityId: payment.id,
    action: "CREATE",
    payload: payment,
  });

  return payment;
}