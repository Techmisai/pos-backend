import express from "express";
import { prisma } from "./db/prisma";
import { ORDER_TYPES } from "./constants";
import swaggerUi from "swagger-ui-express";
import { swaggerSpec } from "./swagger";
import { runSyncOnce } from "./sync/worker";
import { createOrder } from "./services/order.service";
import { addItemToOrder } from "./services/orderItem.service";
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
  const { menuItemId, qty, price } = req.body;

  const item = await addItemToOrder({
    orderId,
    menuItemId,
    qty,
    price,
  });

  res.json(item);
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

app.post("/day-close", async (_req, res) => {
  try {
    const report = await closeDay(new Date());
    res.json(report);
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

app.listen(PORT, () => {
  console.log(`🚀 🏁 ✅ POS backend running on port ${PORT}`);
});

setInterval(() => {
  runSyncOnce().catch(console.error);
}, 15000);