import { prisma } from "../db/prisma";
import { pushOutbox } from "../sync/outbox";
import { ORDER_STATUS } from "../constants";

const HOURS_48 = 48 * 60 * 60 * 1000;

export async function autoCancelStaleOrders() {
  const cutoff = new Date(Date.now() - HOURS_48);

  const orders = await prisma.order.findMany({
    where: {
      createdAt: { lt: cutoff },
      status: { notIn: ["COMPLETED", "CANCELLED"] },
    },
    include: {
      bills: {
        where: { status: { in: ["UNPAID", "PAID"] } },
      },
    },
  });

  for (const order of orders) {
    for (const bill of order.bills) {
      const payments = await prisma.payment.findMany({
        where: { billId: bill.id },
      });

      const refundedAmount = payments.reduce((s, p) => s + p.amount, 0);

      if (refundedAmount > 0) {
        await prisma.payment.create({
          data: {
            billId: bill.id,
            amount: -refundedAmount,
            mode: "REFUND",
          },
        });
      }

      await prisma.bill.update({
        where: { id: bill.id },
        data: { status: "CANCELLED" },
      });

      await prisma.order.update({
        where: { id: order.id },
        data: { status: "CREATED" },
      });

      if (order.orderType === "DINE_IN" && order.tableNo) {
        await prisma.table.updateMany({
          where: {
            name: order.tableNo,
            status: { not: "MAINTENANCE" },
          },
          data: { status: "OCCUPIED" },
        });
      }

      await prisma.auditLog.create({
        data: {
          action: "AUTO_CANCEL_BILL",
          entityId: bill.id,
          reason: "Auto-cancel after 48h inactivity",
        },
      });

      await pushOutbox({
        entityType: "BILL",
        entityId: bill.id,
        action: "AUTO_CANCEL",
        payload: bill,
      });
    }

    const cancelledOrder = await prisma.order.update({
      where: { id: order.id },
      data: { status: ORDER_STATUS.CANCELLED },
    });

    if (order.orderType === "DINE_IN" && order.tableNo) {
      await prisma.table.updateMany({
        where: {
          name: order.tableNo,
          status: { not: "MAINTENANCE" },
        },
        data: { status: "FREE" },
      });
    }

    await prisma.auditLog.create({
      data: {
        action: "AUTO_CANCEL_ORDER",
        entityId: order.id,
        reason: "Auto-cancel after 48h inactivity",
      },
    });

    await pushOutbox({
      entityType: "ORDER",
      entityId: order.id,
      action: "AUTO_CANCEL",
      payload: cancelledOrder,
    });
  }
}