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

  const items = await prisma.orderItem.findMany({
    where: { orderId: bill.orderId },
    select: { qty: true, price: true, isParcelOrigin: true },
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
      addons: { include: { type: true } },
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

export async function recalculateBillTx(tx: any, billId: string) {
  const bill = await tx.bill.findUnique({
    where: { id: billId },
    include: {
      order: true,
      addons: true,
    },
  });

  if (!bill) throw new Error("Bill not found");

  const items = await tx.orderItem.findMany({
    where: { orderId: bill.orderId },
    select: { qty: true, price: true, isParcelOrigin: true },
  });

  if (items.length === 0) throw new Error("Order has no items");

  const addonTotal = bill.addons.reduce(
    (sum: number, a: { quantity: number; amount: number }) =>
      sum + a.quantity * a.amount,
    0
  );

  const amounts = await calculateBillAmounts({
    order: bill.order,
    items,
    addonTotal,
  });

  await tx.bill.update({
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

  return tx.bill.findUnique({
    where: { id: billId },
    include: {
      addons: { include: { type: true } },
      payments: true,
    },
  });
}