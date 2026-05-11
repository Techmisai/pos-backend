import { Router } from "express";
import { prisma } from "../db/prisma";
import { ORDER_TYPES } from "../constants";
import { createOrder, updateOrderMode } from "../services/order.service";
import { addItemToOrder, addCustomItemToOrder, updateOrderItemQty, updateOrderItemPrice } from "../services/orderItem.service";
import { updateOrderStatus } from "../services/orderStatus.service";
import { overrideCompleteOrder } from "../services/orderOverride.service";
import { cancelOrder } from "../services/cancel.service";
import { completeDeliveryOrder, getOrderWithBill } from "../services/orderQuery.service";
import { mergeOrders } from "../services/orderMerge.service";
import { assertPosEditableOrder } from "../guards/externalOrder.guard";
import { getOrCreateParcelOrder } from "../services/parcelMapping.service";
import { getApplicablePrice } from "../services/menuItemPrice.service";

const router = Router();

// ========== CREATE ORDER (UPDATED - supports orderMode) ==========
router.post("/", async (req, res) => {
  const { orderType, tableNo, qoType, orderMode, priceTypeId } = req.body;

  if (!Object.values(ORDER_TYPES).includes(orderType)) {
    return res.status(400).json({ error: "Invalid order type" });
  }

  try {
    const order = await createOrder({ 
      orderType, 
      tableNo, 
      qoType,        // Backward compatibility
      orderMode,     // NEW
      priceTypeId,   // NEW
    });
    res.json(order);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== UPDATE ORDER MODE (NEW) ==========
router.patch("/:orderId/mode", async (req, res) => {
  const { orderId } = req.params;
  const { orderMode, priceTypeId } = req.body;

  if (!orderMode) {
    return res.status(400).json({ error: "orderMode required" });
  }

  try {
    await assertPosEditableOrder(orderId);
    const order = await updateOrderMode(orderId, orderMode, priceTypeId);
    res.json(order);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== MERGE ORDERS ==========
router.post("/merge", async (req, res) => {
  const { sourceOrderId, targetOrderId } = req.body;

  if (!sourceOrderId || !targetOrderId) {
    return res.status(400).json({ error: "sourceOrderId and targetOrderId required" });
  }

  const source = await prisma.order.findUnique({ where: { id: sourceOrderId } });
  if (source?.status === "MERGED") {
    return res.status(400).json({ error: "Order already merged" });
  }

  try {
    const result = await mergeOrders(sourceOrderId, targetOrderId);
    res.json(result);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== GET TODAY'S ORDERS ==========
router.get("/today", async (_req, res) => {
  const now = new Date();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const yesterdayStart = new Date(todayStart);
  yesterdayStart.setDate(yesterdayStart.getDate() - 1);

  const orders = await prisma.order.findMany({
    where: { createdAt: { gte: yesterdayStart, lt: now } },
    include: { items: true, priceType: true },
  });

  const isToday = (d: Date) => d >= todayStart;

  const todayOrders = orders
    .filter(o => isToday(o.createdAt))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const yesterdayOrders = orders
    .filter(o => !isToday(o.createdAt) && !["COMPLETED", "CANCELLED", "MERGED"].includes(o.status))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  res.json([...todayOrders, ...yesterdayOrders]);
});

// ========== GET ORDER BY TABLE ==========
router.get("/by-table/:tableNo", async (req, res) => {
  const { tableNo } = req.params;
  const order = await prisma.order.findFirst({
    where: { tableNo, status: { not: "CANCELLED" } },
    orderBy: { createdAt: "desc" },
    include: { items: true, priceType: true },
  });
  res.json(order ?? null);
});

// ========== ORDER PARCEL MAPPING ==========
router.post("/:orderId/parcel", async (req, res) => {
  try {
    const parcel = await getOrCreateParcelOrder(req.params.orderId);
    res.json(parcel);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== GET ORDER WITH BILL ==========
router.get("/:orderId/with-bill", async (req, res) => {
  try {
    const data = await getOrderWithBill(req.params.orderId);
    res.json(data);
  } catch (e: any) {
    res.status(404).json({ error: e.message });
  }
});

// ========== GET ORDER BILL ==========
router.get("/:orderId/bill", async (req, res) => {
  const { orderId } = req.params;
  try {
    const bill = await prisma.bill.findFirst({
      where: { orderId, status: { not: "CANCELLED" } },
      orderBy: { createdAt: "desc" },
      include: { addons: { include: { type: true } }, payments: true },
    });
    res.json(bill ?? null);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== COMPLETE DELIVERY ORDER ==========
router.patch("/:orderId/delivery-complete", async (req, res) => {
  try {
    const order = await completeDeliveryOrder(req.params.orderId);
    res.json(order);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== ADD ITEM TO ORDER (UPDATED - auto price calculation) ==========
router.post("/:orderId/items", async (req, res) => {
  const { orderId } = req.params;
  const { menuItemId, qty, price, priceTypeId, isParcelOrigin, priceSource } = req.body;

  await assertPosEditableOrder(orderId);

  if (!menuItemId || !qty || qty <= 0) {
    return res.status(400).json({ error: "Invalid input - menuItemId and qty required" });
  }

  try {
    const item = await addItemToOrder({
      orderId,
      menuItemId,
      qty,
      price,           // Optional - auto-calculated if not provided
      priceTypeId,     // NEW - specific price type
      priceSource,     // Optional
      isParcelOrigin,
    });
    res.json(item);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== ADD CUSTOM ITEM ==========
router.post("/:orderId/custom-items", async (req, res) => {
  const { orderId } = req.params;
  const { name, price, qty, isParcelOrigin } = req.body;

  await assertPosEditableOrder(orderId);

  if (!name || !price || !qty || qty <= 0) {
    return res.status(400).json({ error: "Invalid custom item input" });
  }

  try {
    const item = await addCustomItemToOrder({
      orderId,
      name,
      qty,
      price,
      isParcelOrigin,
    });
    res.json(item);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== UPDATE ORDER ITEM PRICE (NEW - manager override) ==========
router.patch("/items/:orderItemId/price", async (req, res) => {
  const { orderItemId } = req.params;
  const { price, reason } = req.body;

  if (price === undefined || price < 0) {
    return res.status(400).json({ error: "Valid price required" });
  }

  try {
    const item = await updateOrderItemPrice(orderItemId, price, reason);
    res.json(item);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== DELETE ALL ITEMS ==========
router.delete("/:orderId/items", async (req, res) => {
  const { orderId } = req.params;
  try {
    await assertPosEditableOrder(orderId);
    await prisma.orderItem.deleteMany({ where: { orderId } });
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== UPDATE ORDER STATUS ==========
router.patch("/:orderId/status", async (req, res) => {
  const { orderId } = req.params;
  const { status } = req.body;
  try {
    const order = await updateOrderStatus(orderId, status);
    res.json(order);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== OVERRIDE COMPLETE ==========
router.post("/:orderId/override-complete", async (req, res) => {
  const { orderId } = req.params;
  const { reason } = req.body;
  try {
    const order = await overrideCompleteOrder(orderId, reason);
    res.json(order);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== CANCEL ORDER ==========
router.post("/:orderId/cancel", async (req, res) => {
  const { orderId } = req.params;
  const reason = req.body?.reason ?? "Cancelled";
  try {
    const o = await cancelOrder(orderId, reason);
    res.json(o);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== ASSIGN EMPLOYEES ==========
router.patch("/:orderId/assignments", async (req, res) => {
  const { orderId } = req.params;
  const { cashierId, waiterId } = req.body;

  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) return res.status(404).json({ error: "Order not found" });

  try {
    await prisma.$transaction(async (tx) => {
      if (cashierId) {
        await tx.orderAssignment.upsert({
          where: { orderId_role: { orderId, role: "CASHIER" } },
          update: { userId: cashierId },
          create: { orderId, userId: cashierId, role: "CASHIER" },
        });
      }
      if (waiterId) {
        await tx.orderAssignment.upsert({
          where: { orderId_role: { orderId, role: "WAITER" } },
          update: { userId: waiterId },
          create: { orderId, userId: waiterId, role: "WAITER" },
        });
      }
    });

    const assignments = await prisma.orderAssignment.findMany({ where: { orderId }, include: { user: true } });
    res.json(assignments);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== ORDER ITEM QUANTITY OPERATIONS ==========
router.patch("/items/:orderItemId/qty", async (req, res) => {
  const { orderItemId } = req.params;
  const { delta } = req.body;

  if (![1, -1].includes(delta)) {
    return res.status(400).json({ error: "Invalid delta" });
  }

  try {
    const orderItem = await prisma.orderItem.findUnique({ where: { id: orderItemId }, include: { menuItem: true } });
    if (!orderItem) return res.status(404).json({ error: "Order item not found" });
    if (orderItem.menuItem && !orderItem.menuItem.isEnabled) {
      return res.status(400).json({ error: "Menu item is disabled" });
    }

    const result = await updateOrderItemQty({ orderItemId, delta });
    res.json(result);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.delete("/items/:orderItemId", async (req, res) => {
  const { orderItemId } = req.params;

  try {
    const orderItem = await prisma.orderItem.findUnique({ where: { id: orderItemId } });
    if (!orderItem) return res.status(404).json({ error: "Order item not found" });

    await assertPosEditableOrder(orderItem.orderId);

    const cookedAgg = await prisma.kitchenItem.aggregate({
      where: { orderItemId: orderItem.id, status: { not: "CANCELLED" } },
      _sum: { qty: true },
    });

    const cookedQty = cookedAgg._sum.qty ?? 0;

    if (cookedQty > 0) {
      const remaining = orderItem.qty - cookedQty;
      if (remaining > 0) {
        const lastTicket = await prisma.kitchenTicket.findFirst({
          where: { orderId: orderItem.orderId },
          orderBy: { seq: "desc" },
        });
        if (!lastTicket) return res.status(400).json({ error: "No kitchen ticket found" });

        await prisma.kitchenItem.create({
          data: { kitchenId: lastTicket.id, orderItemId: orderItem.id, qty: remaining, status: "CANCELLED" },
        });
      }
      await prisma.orderItem.update({ where: { id: orderItem.id }, data: { qty: cookedQty } });
      return res.json({ cancelledRemaining: true });
    }

    await prisma.orderItem.delete({ where: { id: orderItemId } });
    res.json({ removed: true });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

export default router;