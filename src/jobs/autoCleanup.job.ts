import { prisma } from "../db/prisma";
import { pushOutbox } from "../sync/outbox";
import { getSetting } from "../services/settings.service";
import { ORDER_STATUS } from "../constants";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";

const HOURS_12 = 12 * 60 * 60 * 1000;

export async function autoCancelStaleOrders() {
  const cfg = await getSetting("autoCancel", { afterHours: 48 });

  if (!cfg.afterHours || cfg.afterHours <= 0) return;

  const cutoff = new Date(
    Date.now() - cfg.afterHours * 60 * 60 * 1000
  );

  const orders = await prisma.order.findMany({
    where: {
      createdAt: { lt: cutoff },
      status: { notIn: ["COMPLETED", "CANCELLED"] },
    },
    include: {
      bills: true,
    },
  });

  for (const order of orders) {
    const hasPaidBill = order.bills.some(
      bill => bill.status === "PAID"
    );

    if (hasPaidBill) {
      continue;
    }

    const unpaidBills = order.bills.filter(
      bill => bill.status === "UNPAID"
    );

    for (const bill of unpaidBills) {
      await prisma.bill.update({
        where: { id: bill.id },
        data: { status: "CANCELLED" },
      });

      await prisma.auditLog.create({
        data: {
          action: "AUTO_CANCEL_BILL",
          entityId: bill.id,
          reason: `Auto-cancel after ${cfg.afterHours}h inactivity`,
          performedByUserId: getCurrentUserId(),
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
        reason: `Auto-cancel after ${cfg.afterHours}h inactivity`,
        performedByUserId: getCurrentUserId(),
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

export async function autoCancelStaleKitchenTickets() {
  const cutoff = new Date(Date.now() - HOURS_12);

  const tickets = await prisma.kitchenTicket.findMany({
    where: {
      createdAt: { lt: cutoff },
      status: "OPEN",
    },
    include: {
      items: true,
    },
  });

  for (const ticket of tickets) {
    await prisma.kitchenItem.updateMany({
      where: {
        kitchenId: ticket.id,
        status: { notIn: ["DONE", "CANCELLED"] },
      },
      data: { status: "CANCELLED" },
    });

    await prisma.kitchenTicket.update({
      where: { id: ticket.id },
      data: { status: "CANCELLED" },
    });

    await prisma.auditLog.create({
      data: {
        action: "AUTO_CANCEL_KITCHEN_TICKET",
        entityId: ticket.id,
        reason: "Auto-cancel after 12h inactivity",
        performedByUserId: getCurrentUserId(),
      },
    });
  }
}