import { prisma } from "../db/prisma";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";
import { pushOutbox } from "../sync/outbox";
import { applyGst } from "../utils/gstCalculate";
import { getSetting, GstSetting } from "./settings.service";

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

  if (existing) {
    throw new Error("Active bill already exists for this order");
  }

  const items = await prisma.orderItem.findMany({
    where: { orderId },
  });

  if (items.length === 0) {
    throw new Error("No items in order");
  }

  const subtotal = items.reduce(
    (sum, i) => sum + i.qty * i.price,
    0
  );

  const gst = await getSetting<GstSetting>("gst", {
    enabled: false,
    rate: 0,
    rounding: "ROUND",
    priceIncludesTax: false,
  });

  let gstRate = 0;
  let gstAmount = 0;
  let total = subtotal;

  if (gst.enabled) {
    gstRate = gst.rate;

    if (gst.priceIncludesTax) {
      const base = Math.round(
        (subtotal * 100) / (100 + gstRate)
      );

      gstAmount = subtotal - base;
      total = subtotal;
    }
    else {
      const result = applyGst(
        subtotal,
        gstRate,
        gst.rounding
      );

      gstAmount = result.gstAmount;
      total = result.total;
    }
  }

  const bill = await prisma.$transaction(async (tx) => {
    const created = await tx.bill.create({
      data: {
        orderId,
        subtotal,
        gstRate,
        gstAmount,
        total,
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
      performedByUserId: getCurrentUserId(),
    },
  });

  const order = await prisma.order.findUnique({
    where: { id: bill.orderId },
  });

  await prisma.order.update({
    where: { id: bill.orderId },
    data: { status: "CREATED" },
  });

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