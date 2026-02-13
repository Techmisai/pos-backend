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

  const foodSubtotal = items.reduce(
    (sum, i) => sum + i.qty * i.price,
    0
  );

  const standardParcel = await getSetting<{
    enabled: boolean;
    percent: number;
  }>("standardParcel", {
    enabled: false,
    percent: 0,
  });

  let parcelCharge = 0;

  if (
    order.orderType === "QO" &&
    order.qoType === "PARCEL" &&
    standardParcel.enabled
  ) {
    parcelCharge = Math.round(
      (foodSubtotal * standardParcel.percent) / 100
    );
  }

  const standardServiceCharge = await getSetting<{
    enabled: boolean;
    percent: number;
  }>("standardServiceCharge", {
    enabled: false,
    percent: 0,
  });

  let serviceCharge = 0;

  if (
    order.orderType === "DINE_IN" &&
    order.tableNo &&
    standardServiceCharge.enabled
  ) {
    const table = await prisma.table.findFirst({
      where: { name: order.tableNo },
    });

    if (table?.isPremium) {
      serviceCharge = Math.round(
        (foodSubtotal * standardServiceCharge.percent) / 100
      );
    }
  }

  const gst = await getSetting<GstSetting>("gst", {
    enabled: false,
    rate: 0,
    rounding: "ROUND",
    priceIncludesTax: false,
  });

  const subtotal = foodSubtotal;

  const taxableBase =
    subtotal + parcelCharge + serviceCharge;

  let gstRate = 0;
  let gstAmount = 0;
  let total = taxableBase;

  if (gst.enabled) {
    gstRate = gst.rate;

    if (gst.priceIncludesTax) {
      const base = Math.round(
        (taxableBase * 100) / (100 + gstRate)
      );

      gstAmount = taxableBase - base;
      total = taxableBase;
    } else {
      const result = applyGst(
        taxableBase,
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
        parcelCharge,
        serviceCharge,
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