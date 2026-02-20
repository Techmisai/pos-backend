import { prisma } from "../db/prisma";
import { hasActiveBill } from "../guards/activeBillCheck";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";
import { pushOutbox } from "../sync/outbox";
import { calculateBillAmounts } from "./calculateBillAmounts";

export async function createBillFromOrder(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
  });

  if (!order) throw new Error("Order not found");
  if (order.source !== "POS")
    throw new Error("External orders cannot be billed in POS");
  if (order.status === "CANCELLED" || order.status === "COMPLETED")
    throw new Error("Order is closed");

  const existing = await prisma.bill.findFirst({
    where: {
      orderId,
      status: { in: ["UNPAID", "PAID"] },
    },
  });

  if (existing) throw new Error("Active bill already exists for this order");

  const items = await prisma.orderItem.findMany({
    where: { orderId },
  });

  if (items.length === 0) throw new Error("No items in order");

  const amounts = await calculateBillAmounts({
    order,
    items,
    taxableAddonTotal: 0,
    nonTaxableAddonTotal: 0,
  });

  const bill = await prisma.$transaction(async (tx) => {
    const created = await tx.bill.create({
      data: {
        orderId,
        subtotal: amounts.subtotal,
        parcelCharge: amounts.parcelCharge,
        serviceCharge: amounts.serviceCharge,
        gstRate: amounts.gstRate,
        gstAmount: amounts.gstAmount,
        total: amounts.total,
        status: "UNPAID",
      },
    });

    await tx.order.update({
      where: { id: orderId },
      data: { status: "BILLING" },
    });

    if (order.orderType === "DINE_IN" && order.tableNo) {
      await tx.table.updateMany({
        where: {
          name: order.tableNo,
          status: { not: "MAINTENANCE" },
        },
        data: { status: "BILLING" },
      });
    }

    return created;
  });

  await prisma.auditLog.create({
    data: {
      action: "CREATE_BILL",
      entityId: bill.id,
      reason: "Bill created from order",
      performedByUserId: getCurrentUserId(),
    },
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

  for (const p of bill.payments) {
    if (p.amount <= 0) continue;

    await prisma.payment.create({
      data: {
        billId,
        amount: -p.amount,
        mode: p.mode,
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
      performedByUserId: getCurrentUserId(),
    },
  });

  const order = await prisma.order.findUnique({
    where: { id: bill.orderId },
  });

  if (!(await hasActiveBill(prisma, bill.orderId))) {
    await prisma.order.update({
      where: { id: bill.orderId },
      data: { status: "CREATED" },
    });
  }

  if (order?.orderType === "DINE_IN" && order.tableNo) {
    await prisma.table.updateMany({
      where: {
        name: order.tableNo,
        status: { not: "MAINTENANCE" },
      },
      data: { status: "OCCUPIED" },
    });
  }

  await pushOutbox({
    entityType: "BILL",
    entityId: billId,
    action: "CANCEL",
    payload: cancelled,
  });

  return cancelled;
}

export async function cancelBillForMerge(tx: any, billId: string) {
  const bill = await tx.bill.findUnique({
    where: { id: billId },
    include: { payments: true },
  });

  if (!bill) return;

  for (const p of bill.payments) {
    if (p.amount <= 0) continue;

    await prisma.payment.create({
      data: {
        billId,
        amount: -p.amount,
        mode: p.mode,
      },
    });
  }

  await tx.bill.update({
    where: { id: billId },
    data: { status: "CANCELLED" },
  });

  await tx.auditLog.create({
    data: {
      action: "CANCEL_BILL_FOR_MERGE",
      entityId: billId,
      reason: "Bill cancelled due to order merge",
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "BILL",
    entityId: billId,
    action: "CANCEL",
    payload: { id: billId, merge: true },
  });
}