import express from "express";
import cors from "cors";
import { prisma } from "./db/prisma";
import { ORDER_TYPES } from "./constants";
import swaggerUi from "swagger-ui-express";
import { swaggerSpec } from "./swagger";
import { runSyncOnce } from "./sync/worker";
import { createOrder } from "./services/order.service";
import { addItemToOrder, updateOrderItemQty } from "./services/orderItem.service";
import { updateOrderStatus } from "./services/orderStatus.service";
import { overrideCompleteOrder } from "./services/orderOverride.service";
import { createBillFromOrder } from "./services/billing.service";
import { addPayment } from "./services/payment.service";
import { closeDay } from "./services/dayClose.service";
import { printReceipt } from "./services/print.service";
import { setItemAvailability } from "./services/kds.service";
import { cancelOrder } from "./services/cancel.service";
import { cancelBill } from "./services/billing.service";

const app = express();
const PORT = 3000;
const API_KEY = process.env.SYNC_API_KEY;

app.use(cors());
app.use(express.json());
app.use("/swagger", swaggerUi.serve, swaggerUi.setup(swaggerSpec));

app.get("/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "OK", db: "CONNECTED" });
  } catch (err) {
    res.status(500).json({ status: "ERROR", db: "NOT_CONNECTED" });
  }
});

app.get("/sync/health", async (_req, res) => {
  const pending = await prisma.syncOutbox.count({
    where: { status: "PENDING" },
  });

  const failed = await prisma.syncOutbox.count({
    where: { status: "FAILED" },
  });

  const lastFailed = await prisma.syncOutbox.findFirst({
    where: { status: "FAILED" },
    orderBy: { createdAt: "desc" },
    select: { lastError: true, createdAt: true },
  });

  res.json({
    pending,
    failed,
    lastError: lastFailed?.lastError ?? null,
    lastErrorAt: lastFailed?.createdAt ?? null,
  });
});

app.use("/sync", (req, res, next) => {
  const key = req.header("x-sync-key");
  if (!API_KEY || key !== API_KEY) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
});

// ───── ORDER MANAGEMENT ─────

app.post("/orders", async (req, res) => {
  const { orderType, tableNo } = req.body;

  if (!Object.values(ORDER_TYPES).includes(orderType)) {
    return res.status(400).json({ error: "Invalid order type" });
  }

  const order = await createOrder({ orderType, tableNo });
  res.json(order);
});

app.post("/orders/:orderId/items", async (req, res) => {
  const { orderId } = req.params;
  const { menuItemId, qty } = req.body;

  if (!menuItemId || qty <= 0) {
    return res.status(400).json({ error: "Invalid input" });
  }

  const menuItem = await prisma.menuItem.findUnique({
    where: { id: menuItemId },
  });

  if (!menuItem || !menuItem.isEnabled) {
    return res.status(400).json({ error: "Invalid menu item" });
  }

  const item = await addItemToOrder({
    orderId,
    menuItemId,
    qty,
    price: menuItem.price,
  });

  res.json(item);
});

app.patch("/orders/items/:orderItemId/qty", async (req, res) => {
  const { orderItemId } = req.params;
  const { delta } = req.body;

  if (![1, -1].includes(delta)) {
    return res.status(400).json({ error: "Invalid delta" });
  }

  try {
    const result = await updateOrderItemQty({
      orderItemId,
      delta,
    });
    res.json(result);
  }
  catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.patch("/orders/:orderId/status", async (req, res) => {
  const { orderId } = req.params;
  const { status } = req.body;

  try {
    const order = await updateOrderStatus(orderId, status);
    res.json(order);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/orders/:orderId/override-complete", async (req, res) => {
  const { orderId } = req.params;
  const { reason } = req.body;

  try {
    const order = await overrideCompleteOrder(orderId, reason);
    res.json(order);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/orders/:orderId/bill", async (req, res) => {
  const { orderId } = req.params;

  try {
    const bill = await createBillFromOrder(orderId);
    res.json(bill);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.get("/orders/by-table/:tableNo", async (req, res) => {
  const { tableNo } = req.params;

  const order = await prisma.order.findFirst({
    where: {
      tableNo,
      status: { not: "CANCELLED" },
    },
    orderBy: { createdAt: "desc" },
    include: { items: true },
  });

  res.json(order ?? null);
});

app.get("/orders/:orderId/bill", async (req, res) => {
  const { orderId } = req.params;

  const bill = await prisma.bill.findFirst({
    where: {
      orderId,
      status: { not: "CANCELLED" },
    },
    orderBy: { createdAt: "desc" },
  });

  res.json(bill);
});

app.post("/orders/:orderId/cancel", async (req, res) => {
  const { orderId } = req.params;
  const { reason } = req.body;

  try {
    const o = await cancelOrder(orderId, reason);
    res.json(o);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.get("/orders/today", async (_req, res) => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);

  const end = new Date(start);
  end.setDate(end.getDate() + 1);

  const orders = await prisma.order.findMany({
    where: {
      createdAt: {
        gte: start,
        lt: end,
      },
    },
    orderBy: { createdAt: "asc" },
    include: {
      items: true,
    },
  });

  const counters: Record<string, number> = {
    DINE_IN: 0,
    PARCEL: 0,
    DELIVERY: 0,
  };

  const withSequence = orders.map((order) => {
    counters[order.orderType] += 1;

    return {
      ...order,
      sequence: counters[order.orderType],
    };
  });

  res.json(withSequence);
});

// ───── BILL MANAGEMENT ─────

app.post("/bills/:billId/payments", async (req, res) => {
  const { billId } = req.params;
  const { amount, mode } = req.body;

  try {
    const payment = await addPayment(billId, amount, mode);
    res.json(payment);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/bills/:billId/print", async (req, res) => {
  const { billId } = req.params;
  res.json({ status: "PRINT_REQUESTED" });
  printReceipt({ billId }).catch(console.error);
});

app.patch("/kds/items/:menuItemId", async (req, res) => {
  const { menuItemId } = req.params;
  const { isEnabled } = req.body;

  const item = await setItemAvailability(menuItemId, isEnabled);
  res.json(item);
});

app.post("/bills/:billId/cancel", async (req, res) => {
  const { billId } = req.params;
  const { reason } = req.body;

  try {
    const b = await cancelBill(billId, reason);
    res.json(b);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ───── MENU MANAGEMENT ─────

app.post("/menu/items", async (req, res) => {
  const { name, price, session, isEnabled = true } = req.body;

  if (!name || price <= 0 || !session) {
    return res.status(400).json({ error: "Invalid input" });
  }

  const item = await prisma.menuItem.create({
    data: { name: name.trim(), price, session, isEnabled },
  });

  res.json(item);
});

app.patch("/menu/items/:id", async (req, res) => {
  const { id } = req.params;
  const { name, price, session } = req.body;

  const item = await prisma.menuItem.update({
    where: { id },
    data: {
      ...(name && { name: name.trim() }),
      ...(price && { price }),
      ...(session && { session }),
    },
  });

  res.json(item);
});

app.patch("/menu/items/:id/enable", async (req, res) => {
  const { id } = req.params;
  const { isEnabled } = req.body;

  const item = await prisma.menuItem.update({
    where: { id },
    data: { isEnabled },
  });

  res.json(item);
});

app.get("/menu/items", async (req, res) => {
  const { session } = req.query as { session?: string };

  const items = await prisma.menuItem.findMany({
    where: {
      ...(session && { session }),
      isEnabled: true,
    },
    orderBy: { name: "asc" },
  });

  res.json(items);
});

// ───── SESSION MANAGEMENT ─────

app.get("/sessions/current", async (_req, res) => {
  const session = await prisma.session.findFirst({
    where: { isActive: true },
  });

  res.json(session);
});

app.post("/sessions/switch", async (req, res) => {
  const { name } = req.body; // MORNING / AFTERNOON / EVENING

  if (!name) {
    return res.status(400).json({ error: "Session name required" });
  }

  await prisma.session.updateMany({
    data: { isActive: false },
  });

  const session = await prisma.session.upsert({
    where: { name },
    update: { isActive: true },
    create: { name, isActive: true },
  });

  res.json(session);
});

// ───── TABLE MANAGEMENT ─────

app.post("/tables", async (req, res) => {
  const { name, capacity } = req.body;

  if (!name) {
    return res.status(400).json({ error: "Table name required" });
  }

  const table = await prisma.table.create({
    data: { name: name.trim(), capacity },
  });

  res.json(table);
});

app.patch("/tables/:id", async (req, res) => {
  const { id } = req.params;
  const { name, capacity } = req.body;

  const table = await prisma.table.update({
    where: { id },
    data: {
      ...(name && { name: name.trim() }),
      ...(capacity && { capacity }),
    },
  });

  res.json(table);
});

app.patch("/tables/:id/enable", async (req, res) => {
  const { id } = req.params;
  const { isActive } = req.body;

  const table = await prisma.table.update({
    where: { id },
    data: { isActive },
  });

  res.json(table);
});

app.get("/tables", async (_req, res) => {
  const tables = await prisma.table.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
  });

  res.json(tables);
});

app.patch("/tables/:id/status", async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (!["FREE", "OCCUPIED", "BILLING", "MAINTENANCE"].includes(status)) {
    return res.status(400).json({ error: "Invalid status" });
  }

  const table = await prisma.table.update({
    where: { id },
    data: { status },
  });

  res.json(table);
});

// ───── REPORT MANAGEMENT ─────

app.post("/day-close", async (_req, res) => {
  try {
    const report = await closeDay(new Date());
    res.json(report);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.get("/reports/day-closes", async (_req, res) => {
  const list = await prisma.dayClose.findMany({
    orderBy: { date: "desc" },
  });
  res.json(list);
});

app.get("/reports/sales", async (req, res) => {
  const { from, to } = req.query as { from?: string; to?: string };

  const where =
    from && to
      ? {
          createdAt: {
            gte: new Date(from),
            lte: new Date(to),
          },
        }
      : {};

  const payments = await prisma.payment.findMany({ where });

  const summary = payments.reduce(
    (a, p) => {
      if (p.amount > 0) a.gross += p.amount;
      if (p.amount < 0) a.refund += Math.abs(p.amount);

      a.net += p.amount;

      if (p.mode === "CASH") a.cash += p.amount;
      if (p.mode === "UPI") a.upi += p.amount;
      if (p.mode === "CARD") a.card += p.amount;

      return a;
    },
    { gross: 0, refund: 0, net: 0, cash: 0, upi: 0, card: 0 }
  );

  res.json(summary);
});

app.get("/reports/audit", async (_req, res) => {
  const logs = await prisma.auditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  res.json(logs);
});

///////////////////////////////////////////////////////////////

app.listen(PORT, () => {
  console.log(`🚀 🏁 ✅ POS backend running on port ${PORT}`);
});

setInterval(() => {
  runSyncOnce().catch(console.error);
}, 15000);