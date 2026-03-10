import { prisma } from "../db/prisma";
import { pushOutbox } from "../sync/outbox";
import { calculateBillAmounts } from "./calculateBillAmounts";

export async function recalculateBill(billId: string) {
  const bill = await prisma.bill.findUnique({
    where: { id: billId },
    include: {
      order: {
        include: {
          items: {
            select: { qty: true, price: true, isParcelOrigin: true, priceSource: true },
          },
        },
      },
      addons: { include: { type: true } },
      payments: true,
    },
  });

  if (!bill) throw new Error("Bill not found");

  const items = bill.order.items;

  if (items.length === 0) throw new Error("Order has no items");

  let taxableAddonTotal = 0;
  let nonTaxableAddonTotal = 0;

  for (const a of bill.addons) {
    const total = a.quantity * a.amount;
    if (a.type.isGstApplicable) taxableAddonTotal += total;
    else nonTaxableAddonTotal += total;
  }

  const amounts = await calculateBillAmounts({
    order: bill.order,
    items,
    taxableAddonTotal,
    nonTaxableAddonTotal,
  });

  const updatedBill = await prisma.bill.update({
    where: { id: billId },
    data: {
      subtotal: amounts.subtotal,
      parcelCharge: amounts.parcelCharge,
      serviceCharge: amounts.serviceCharge,
      gstRate: amounts.gstRate,
      gstAmount: amounts.gstAmount,
      total: amounts.total,
    },
    include: {
      addons: { include: { type: true } },
      payments: true,
    },
  });

  await pushOutbox({
    entityType: "BILL",
    entityId: billId,
    action: "UPDATE",
    payload: updatedBill,
  });

  return updatedBill;
}

export async function recalculateBillTx(tx: any, billId: string) {
  const bill = await tx.bill.findUnique({
    where: { id: billId },
    include: {
      order: {
        include: {
          items: {
            select: { qty: true, price: true, isParcelOrigin: true, priceSource: true },
          },
        },
      },
      addons: { include: { type: true } },
      payments: true,
    },
  });

  if (!bill) throw new Error("Bill not found");

  const items = bill.order.items;

  if (items.length === 0) throw new Error("Order has no items");

  let taxableAddonTotal = 0;
  let nonTaxableAddonTotal = 0;

  for (const a of bill.addons) {
    const total = a.quantity * a.amount;
    if (a.type.isGstApplicable) taxableAddonTotal += total;
    else nonTaxableAddonTotal += total;
  }

  const amounts = await calculateBillAmounts({
    order: bill.order,
    items,
    taxableAddonTotal,
    nonTaxableAddonTotal,
  });

  return tx.bill.update({
    where: { id: billId },
    data: {
      subtotal: amounts.subtotal,
      parcelCharge: amounts.parcelCharge,
      serviceCharge: amounts.serviceCharge,
      gstRate: amounts.gstRate,
      gstAmount: amounts.gstAmount,
      total: amounts.total,
    },
    include: {
      addons: { include: { type: true } },
      payments: true,
    },
  });
}