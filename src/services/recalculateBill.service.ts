import { prisma } from "../db/prisma";
import { pushOutbox } from "../sync/outbox";
import { calculateBillAmounts } from "./calculateBillAmounts";

export async function recalculateBill(billId: string) {
  const bill = await prisma.bill.findUnique({
    where: { id: billId },
    include: {
      order: true,
      addons: true,
    },
  });

  if (!bill) throw new Error("Bill not found");
  // if (bill.status !== "UNPAID") throw new Error("Cannot modify a closed bill");

  const items = await prisma.orderItem.findMany({
    where: { orderId: bill.orderId },
  });

  if (items.length === 0) throw new Error("Order has no items");

  const addonTotal = bill.addons.reduce(
    (sum, a) => sum + a.quantity * a.amount,
    0
  );

  const amounts = await calculateBillAmounts({
    order: bill.order,
    items,
    addonTotal,
  });

  await prisma.bill.update({
    where: { id: billId },
    data: {
      subtotal: amounts.subtotal,
      parcelCharge: amounts.parcelCharge,
      serviceCharge: amounts.serviceCharge,
      gstRate: amounts.gstRate,
      gstAmount: amounts.gstAmount,
      total: amounts.total,
    },
  });

  const fullBill = await prisma.bill.findUnique({
    where: { id: billId },
    include: {
      addons: {
        include: { type: true },
      },
      payments: true,
    },
  });

  await pushOutbox({
    entityType: "BILL",
    entityId: billId,
    action: "UPDATE",
    payload: fullBill,
  });

  return fullBill;
}