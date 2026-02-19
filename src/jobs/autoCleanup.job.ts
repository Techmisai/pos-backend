import { prisma } from "../db/prisma";
import { getSetting } from "../services/settings.service";
import { cancelOrder } from "../services/cancel.service";
import { pushOutbox } from "../sync/outbox";

const SYSTEM_USER_ID: string | null = null;
const DEFAULT_AFTER_HOURS = 10;

export async function autoCancelStaleOrders() {

  const raw = await getSetting("autoCancel", {
    afterHours: DEFAULT_AFTER_HOURS,
  });

  const afterHours =
    typeof raw?.afterHours === "number" && raw.afterHours > 0
      ? raw.afterHours
      : DEFAULT_AFTER_HOURS;

  const cutoff = new Date(
    Date.now() - afterHours * 60 * 60 * 1000
  );

  const orders = await prisma.order.findMany({
    where: {
      createdAt: { lt: cutoff },
      status: { notIn: ["COMPLETED", "CANCELLED", "MERGED"] },
    },
    select: { id: true },
  });

  if (orders.length === 0) {
    return;
  }

  for (const order of orders) {
    try {
      const cancelledOrder = await cancelOrder(
        order.id,
        `AUTO_CANCEL_AFTER_${afterHours}H`,
        {
          system: true,
          performedByUserId: SYSTEM_USER_ID,
        }
      );

      await prisma.auditLog.create({
        data: {
          action: "AUTO_CANCEL_ORDER",
          entityId: order.id,
          reason: `Auto-cancel after ${afterHours}h inactivity`,
          performedByUserId: SYSTEM_USER_ID,
        },
      });

      await pushOutbox({
        entityType: "ORDER",
        entityId: order.id,
        action: "AUTO_CANCEL",
        payload: cancelledOrder,
      });
    }
    catch (err) {
      console.error(
        `[AUTO-CANCEL] FAILED for order ${order.id}`,
        err
      );
    }
  }
}

const KITCHEN_STALE_MS = 12 * 60 * 60 * 1000;

export async function autoCancelStaleKitchenTickets() {
  const cutoff = new Date(Date.now() - KITCHEN_STALE_MS);

  const tickets = await prisma.kitchenTicket.findMany({
    where: {
      createdAt: { lt: cutoff },
      status: "OPEN",
    },
    select: { id: true },
  });

  if (tickets.length === 0) return;

  for (const ticket of tickets) {
    try {
      await prisma.kitchenItem.updateMany({
        where: {
          kitchenId: ticket.id,
          status: { notIn: ["DONE", "CANCELLED"] },
        },
        data: { status: "CANCELLED" },
      });

      const cancelledTicket = await prisma.kitchenTicket.update({
        where: { id: ticket.id },
        data: { status: "CANCELLED" },
      });

      await prisma.auditLog.create({
        data: {
          action: "AUTO_CANCEL_KITCHEN_TICKET",
          entityId: ticket.id,
          reason: "Auto-cancel after 12h inactivity",
          performedByUserId: SYSTEM_USER_ID,
        },
      });

      await pushOutbox({
        entityType: "KITCHEN_TICKET",
        entityId: ticket.id,
        action: "AUTO_CANCEL",
        payload: cancelledTicket,
      });
    }
    catch (err) {
      console.error(
        "[AUTO-CANCEL] Failed to cancel kitchen ticket",
        ticket.id,
        err
      );
    }
  }
}