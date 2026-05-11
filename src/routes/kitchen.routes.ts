import { Router } from "express";
import { prisma } from "../db/prisma";
import { isKitchenEnabled } from "../services/settings.service";
import { setItemAvailability } from "../services/kds.service";
import { hasActiveBill } from "../guards/activeBillCheck";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";

const router = Router();

// ========== SEND TO KITCHEN ==========
router.post("/send/:orderId", async (req, res) => {
  if (!(await isKitchenEnabled())) return res.json({ skipped: true });

  const { orderId } = req.params;

  const result = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!order) throw new Error("Order not found");

    const previousKitchenItems = await tx.kitchenItem.findMany({
      where: { kitchen: { orderId } },
      select: { orderItemId: true, qty: true },
    });

    const sentQtyMap = new Map<string, number>();
    for (const item of previousKitchenItems) {
      sentQtyMap.set(item.orderItemId, (sentQtyMap.get(item.orderItemId) ?? 0) + item.qty);
    }

    const deltaItems: { orderItemId: string; qty: number }[] = [];
    for (const orderItem of order.items) {
      const alreadySent = sentQtyMap.get(orderItem.id) ?? 0;
      const delta = orderItem.qty - alreadySent;
      if (delta > 0) deltaItems.push({ orderItemId: orderItem.id, qty: delta });
    }

    if (deltaItems.length === 0) return { skipped: true };

    const lastTicket = await tx.kitchenTicket.findFirst({ where: { orderId }, orderBy: { seq: "desc" }, select: { seq: true } });
    const ticket = await tx.kitchenTicket.create({
      data: { orderId, seq: (lastTicket?.seq ?? 0) + 1, status: "OPEN", isCapNotified: false },
    });

    await tx.kitchenItem.createMany({
      data: deltaItems.map((i) => ({ kitchenId: ticket.id, orderItemId: i.orderItemId, qty: i.qty, status: "PENDING" })),
    });

    await tx.order.update({ where: { id: orderId }, data: { status: "CREATED" } });
    return { ticketId: ticket.id };
  });

  res.json(result);
});

// ========== GET KITCHEN ORDERS ==========
router.get("/orders", async (_req, res) => {
  if (!(await isKitchenEnabled())) return res.json([]);

  const tickets = await prisma.kitchenTicket.findMany({
    where: { status: "OPEN", order: { status: { notIn: ["CANCELLED", "COMPLETED", "MERGED"] } } },
    select: {
      id: true, seq: true, createdAt: true, orderId: true,
      order: { select: { id: true, tableNo: true, orderType: true } },
      items: {
        select: {
          id: true, qty: true, status: true,
          orderItem: { select: { id: true, isParcelOrigin: true, menuItem: { select: { id: true, name: true } } } },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  res.json(tickets);
});

// ========== UPDATE KITCHEN ITEM STATUS ==========
router.patch("/items/:id/status", async (req, res) => {
  if (!(await isKitchenEnabled())) return res.status(403).json({ error: "Kitchen module disabled" });

  const { id } = req.params;
  const { status } = req.body;
  const allowed = ["PENDING", "PREPARING", "DONE", "CANCELLED"];

  if (!allowed.includes(status)) return res.status(400).json({ error: "Invalid status" });

  const item = await prisma.kitchenItem.update({ where: { id }, data: { status } });

  await prisma.auditLog.create({
    data: { action: "UPDATE_KITCHEN_ITEM_STATUS", entityId: item.id, reason: `Kitchen item status changed to ${status}`, performedByUserId: getCurrentUserId() },
  });

  res.json(item);
});

// ========== COMPLETE TICKET ==========
router.post("/ticket/:ticketId/complete", async (req, res) => {
  if (!(await isKitchenEnabled())) return res.status(403).json({ error: "Kitchen module disabled" });

  const { ticketId } = req.params;
  const ticket = await prisma.kitchenTicket.findUnique({ where: { id: ticketId }, include: { items: true } });
  if (!ticket) return res.status(404).json({ error: "Ticket not found" });

  await prisma.kitchenItem.updateMany({
    where: { kitchenId: ticket.id, status: { notIn: ["DONE", "CANCELLED"] } },
    data: { status: "DONE" },
  });

  await prisma.kitchenTicket.update({ where: { id: ticket.id }, data: { status: "COMPLETED" } });

  const openTickets = await prisma.kitchenTicket.count({ where: { orderId: ticket.orderId, status: { not: "COMPLETED" } } });

  if (!(await hasActiveBill(prisma, ticket.orderId))) {
    await prisma.order.update({ where: { id: ticket.orderId }, data: { status: openTickets === 0 ? "READY" : "CREATED" } });
  }

  res.json({ ticketId: ticket.id, orderId: ticket.orderId, forced: true });
});

// ========== CANCEL TICKET ==========
router.post("/ticket/:ticketId/cancel", async (req, res) => {
  if (!(await isKitchenEnabled())) return res.status(403).json({ error: "Kitchen module disabled" });

  const { ticketId } = req.params;
  const { reason } = req.body;

  if (!reason) return res.status(400).json({ error: "Cancel reason required" });

  const ticket = await prisma.kitchenTicket.findUnique({ where: { id: ticketId }, include: { items: true } });
  if (!ticket) return res.status(404).json({ error: "Kitchen ticket not found" });
  if (ticket.status === "CANCELLED") return res.json({ ticketId, alreadyCancelled: true });

  await prisma.$transaction(async (tx) => {
    await tx.kitchenItem.updateMany({
      where: { kitchenId: ticket.id, status: { notIn: ["DONE", "CANCELLED"] } },
      data: { status: "CANCELLED" },
    });

    await tx.kitchenTicket.update({ where: { id: ticket.id }, data: { status: "CANCELLED" } });

    const openTickets = await tx.kitchenTicket.count({
      where: { orderId: ticket.orderId, status: { notIn: ["COMPLETED", "CANCELLED", "MERGED"] } },
    });

    await tx.order.update({ where: { id: ticket.orderId }, data: { status: openTickets === 0 ? "CREATED" : "CREATED" } });

    await tx.auditLog.create({ data: { action: "CANCEL_KITCHEN_TICKET", entityId: ticket.id, reason, performedByUserId: getCurrentUserId() } });
  });

  res.json({ ticketId, orderId: ticket.orderId, cancelled: true });
});

// ========== GET ORDER SUMMARY ==========
router.get("/order/:orderId/summary", async (req, res) => {
  if (!(await isKitchenEnabled())) {
    return res.json({ orderId: req.params.orderId, hasTicket: false, totalItems: 0, doneItems: 0, pendingItems: 0, isReady: true, isCapNotified: false });
  }

  const { orderId } = req.params;
  const tickets = await prisma.kitchenTicket.findMany({
    where: { orderId, status: { not: "CANCELLED" } },
    include: { items: true },
    orderBy: { seq: "asc" },
  });

  if (tickets.length === 0) {
    return res.json({ orderId, hasTicket: false, totalItems: 0, doneItems: 0, pendingItems: 0, isReady: false, isCapNotified: false });
  }

  const activeTickets = tickets.filter((t) => t.status !== "COMPLETED");
  const activeItems = activeTickets.flatMap((t) => t.items);
  const pendingItems = activeItems.filter((i) => i.status === "PENDING" || i.status === "PREPARING").length;
  const doneItems = activeItems.filter((i) => i.status === "DONE").length;
  const activeTicket = activeTickets[activeTickets.length - 1] ?? null;

  res.json({
    orderId, hasTicket: true, totalItems: activeItems.length, doneItems, pendingItems,
    isReady: pendingItems === 0, isCapNotified: activeTicket?.isCapNotified ?? false,
  });
});

// ========== NOTIFY CAPTAIN ==========
router.post("/order/:orderId/notify-captain", async (req, res) => {
  if (!(await isKitchenEnabled())) return res.status(403).json({ error: "Kitchen module disabled" });

  const { orderId } = req.params;
  const ticket = await prisma.kitchenTicket.findFirst({ where: { orderId }, orderBy: { seq: "desc" } });

  if (!ticket) return res.status(404).json({ error: "No kitchen ticket found for order" });
  if (ticket.isCapNotified) return res.json({ orderId, ticketId: ticket.id, alreadyNotified: true });

  await prisma.kitchenTicket.update({ where: { id: ticket.id }, data: { isCapNotified: true } });

  await prisma.auditLog.create({ data: { action: "NOTIFY_CAPTAIN", entityId: ticket.id, reason: "Captain notified from kitchen", performedByUserId: getCurrentUserId() } });

  res.json({ orderId, ticketId: ticket.id, notified: true });
});

// ========== COMPLETE ALL ==========
router.post("/complete-all", async (_req, res) => {
  if (!(await isKitchenEnabled())) return res.status(403).json({ error: "Kitchen module disabled" });

  const tickets = await prisma.kitchenTicket.findMany({ where: { status: "OPEN" } });

  for (const ticket of tickets) {
    await prisma.$transaction(async (tx) => {
      await tx.kitchenItem.updateMany({
        where: { kitchenId: ticket.id, status: { notIn: ["DONE", "CANCELLED"] } },
        data: { status: "DONE" },
      });

      await tx.kitchenTicket.update({ where: { id: ticket.id }, data: { status: "COMPLETED", isCapNotified: true } });
      await tx.order.update({ where: { id: ticket.orderId }, data: { status: "READY" } });

      await tx.auditLog.create({ data: { action: "FORCE_COMPLETE_KITCHEN_TICKET", entityId: ticket.id, reason: "Manual bulk completion", performedByUserId: getCurrentUserId() } });
    });
  }

  res.json({ completedTickets: tickets.length });
});

// ========== KDS ITEM AVAILABILITY ==========
router.patch("/items/:menuItemId", async (req, res) => {
  if (!(await isKitchenEnabled())) return res.status(403).json({ error: "Kitchen module disabled" });

  const { menuItemId } = req.params;
  const { isEnabled } = req.body;

  const item = await setItemAvailability(menuItemId, isEnabled);
  res.json(item);
});

export default router;