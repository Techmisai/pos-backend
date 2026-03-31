import express from "express";
import cors from "cors";
import { prisma } from "./db/prisma";
import { runAllSeeds } from "../prisma/seed/seed";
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
import { autoCancelStaleKitchenTickets, autoCancelStaleOrders } from "./jobs/autoCleanup.job";
import { getMonthRange } from "./utils/reportDate";
import { getAllSettings, getSetting, isKitchenEnabled, updateSetting } from "./services/settings.service";
import { posLockGuard } from "./middlewares/posLock.middleware";
import { SettingKey, SETTINGS_DEFAULTS } from "./services/settings.default";
import { generateBillingReceipt } from "./services/receipts/billing.receipt";
import { generateOrderReceipt } from "./services/receipts/order.receipt";
import { autoSwitchSession, isAutoSessionEnabled } from "./services/session.service";
import { hasSessionConflict } from "./utils/sessionTime";
import { createExternalOrder } from "./services/externalOrder.service";
import { pollExternalOrders } from "./services/externalPoller.service";
import { assertPosEditableOrder } from "./guards/externalOrder.guard";
import { completeDeliveryOrder, getOrderWithBill } from "./services/orderQuery.service";
import { getExternalMenuMappings, saveExternalMenuMapping } from "./services/externalMenuMap.service";
import { createUser, deleteUser, listUsers, loginUser, setUserActive, updateUser } from "./services/user.service";
import { attachUser } from "./middlewares/userContext.middleware";
import { requireUser } from "./guards/requireUser";
import { getCurrentUserId } from "./middlewares/requestContext.middleware";
import { pushOutbox } from "./sync/outbox";
import { getOrderHistoryForRefunds, refundOrder } from "./services/refund.service";
import { normalizeSetting } from "./utils/normalizeSetting";
import { addAddonToBill, removeAddonFromBill, setAddonQuantity } from "./services/billAddon.service";
import { createAddonType, deleteAddonType, getAddonTypes, getAllAddonTypes, reorderAddonTypes, updateAddonType } from "./services/addonType.service";
import { recalculateBill } from "./services/recalculateBill.service";
import { mergeOrders } from "./services/orderMerge.service";
import { hasActiveBill } from "./guards/activeBillCheck";
import { getDeviceConfig, updateDeviceConfig } from "./config/deviceConfig";
import { requireRegisteredPOS } from "./guards/posRegistration.guard";
import { mergeMappedParcelBeforeBilling } from "./services/mergeMappedParcel.service";
import { getOrCreateParcelOrder } from "./services/parcelMapping.service";

const app = express();
const PORT = 3000;
const API_KEY = process.env.SYNC_API_KEY;

app.use(cors());
app.use(express.json());
app.use("/swagger", swaggerUi.serve, swaggerUi.setup(swaggerSpec));

async function bootstrap() {
  const config = getDeviceConfig();

  if (!config.isSeeded) {
    await runAllSeeds();
    updateDeviceConfig({ isSeeded: true });
  }
}

bootstrap();

app.get("/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "OK", db: "CONNECTED" });
  } catch (err) {
    res.status(500).json({ status: "ERROR", db: "NOT_CONNECTED" });
  }
});

app.use(requireRegisteredPOS);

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

app.get("/version", (_req, res) => {
  res.json({
    version: "1.0.0",
  });
});

// ───── USER MANAGEMENT ─────

app.get("/users", async (_req, res) => {
  const users = await listUsers();
  res.json(users);
});

app.post("/users", async (req, res) => {
  try {
    const user = await createUser(req.body);
    res.json(user);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/users/login", async (req, res) => {
  try {
    const user = await loginUser(req.body);
    res.json(user);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.patch("/users/:id", async (req, res) => {
  const user = await updateUser(req.params.id, req.body);
  res.json(user);
});

app.patch("/users/:id/active", async (req, res) => {
  const user = await setUserActive(
    req.params.id,
    !!req.body.isActive
  );
  res.json(user);
});

app.delete("/users/:id", async (req, res) => {
  await deleteUser(req.params.id);
  res.json({ message: "User deleted" });
});

// ───── SETTINGS MANAGEMENT ─────

app.get("/settings", async (_req, res) => {
  const list = await getAllSettings();

  const normalized = list.map((s) => ({
    key: s.key,
    value: normalizeSetting(s.key as SettingKey, s.value),
  }));

  res.json(normalized);
});

app.get("/settings/:key", async (req, res) => {
  const key = req.params.key as SettingKey;

  if (!(key in SETTINGS_DEFAULTS)) {
    return res.status(400).json({
      error: "Unknown setting key",
    });
  }

  const defaultValue = SETTINGS_DEFAULTS[key];
  const value = await getSetting(key, defaultValue);

  res.json(value);
});

app.patch("/settings/:key", async (req, res) => {
  const key = req.params.key as SettingKey;

  if (!(key in SETTINGS_DEFAULTS)) {
    return res.status(400).json({ error: "Unknown setting key" });
  }

  const incomingValue = req.body.value ?? SETTINGS_DEFAULTS[key];

  if (key === "standardParcel") {
    const sp = incomingValue as {
      enabled: boolean;
      percent: number;
      minimum: number;
    };

    if (sp?.enabled === true) {
      await updateSetting("parcelPriceInclusive", false);
    }
  }

  if (key === "parcelPriceInclusive") {
    if (incomingValue === true) {
      await updateSetting("standardParcel", {
        enabled: false,
        percent: 0,
        minimum: 0,
      });
    }
  }

  const updated = await updateSetting(key, incomingValue);

  res.json(updated.value);
});

app.post("/external/orders", async (req, res) => {
  const key = req.headers["x-sync-key"];
  if (key !== process.env.SYNC_API_KEY) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    const order = await createExternalOrder(req.body);
    res.json(order);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ───── RECIEPT MANAGEMENT ─────

app.get("/billing/:billId/receipt", async (req, res) => {
  await generateBillingReceipt(req.params.billId, res);
});

app.get("/order/:orderId/receipt", async (req, res) => {
  const isPreview =
    String(req.query.isPreview ?? "false").toLowerCase() === "true";

  await generateOrderReceipt(req.params.orderId, res, { isPreview });
});

// ───── AUTH GUARDS (GLOBAL) ─────

app.use(attachUser);
app.use(requireUser());
app.use(posLockGuard);

// ───── AUTH GUARDS (GLOBAL) ─────

// ───── ORDER MANAGEMENT ─────

app.post("/orders", async (req, res) => {
  const { orderType, tableNo, qoType } = req.body;

  if (!Object.values(ORDER_TYPES).includes(orderType)) {
    return res.status(400).json({ error: "Invalid order type" });
  }

  const order = await createOrder({ orderType, tableNo, qoType });
  res.json(order);
});

app.post("/orders/:orderId/parcel", async (req, res) => {
  try {
    const parcel = await getOrCreateParcelOrder(req.params.orderId);
    res.json(parcel);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.get("/orders/:orderId/with-bill", async (req, res) => {
  try {
    const data = await getOrderWithBill(req.params.orderId);
    res.json(data);
  } catch (e: any) {
    res.status(404).json({ error: e.message });
  }
});

app.patch("/orders/:orderId/delivery-complete", async (req, res) => {
  try {
    const order = await completeDeliveryOrder(req.params.orderId);
    res.json(order);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/orders/:orderId/items", async (req, res) => {
  const { orderId } = req.params;
  const { menuItemId, qty, isPremium = false, isSelfService = false } = req.body;

  await assertPosEditableOrder(orderId);

  if (!menuItemId || qty <= 0) {
    return res.status(400).json({ error: "Invalid input" });
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
  });

  if (!order) {
    return res.status(404).json({ error: "Order not found" });
  }

  const [
    parcelPriceInclusive,
    premiumPriceInclusive,
    selfServicePriceInclusive
  ] = await Promise.all([
    getSetting<boolean>("parcelPriceInclusive", SETTINGS_DEFAULTS.parcelPriceInclusive),
    getSetting<boolean>("premiumPriceInclusive", SETTINGS_DEFAULTS.premiumPriceInclusive),
    getSetting<boolean>("selfServicePriceInclusive", SETTINGS_DEFAULTS.selfServicePriceInclusive)
  ]);

  const menuItem = await prisma.menuItem.findUnique({
    where: { id: menuItemId },
  });

  if (!menuItem) {
    return res.status(400).json({ error: "Menu item not found" });
  }

  if (!menuItem.isEnabled) {
    return res.status(400).json({ error: "Menu item is disabled" });
  }

  let finalPrice = menuItem.price;
  let priceSource: "NORMAL" | "PARCEL" | "PREMIUM" | "SELF_SERVICE" = "NORMAL";

  const isParcel =
    order.orderType === "QO" &&
    order.qoType === "PARCEL";

  if (isParcel && parcelPriceInclusive) {
    finalPrice = menuItem.parcelPrice ?? menuItem.price;
    priceSource = "PARCEL";
  }

  else if (isPremium && premiumPriceInclusive) {
    finalPrice = menuItem.premiumPrice ?? menuItem.price;
    priceSource = "PREMIUM";
  }

  else if (isSelfService && selfServicePriceInclusive) {
    finalPrice = menuItem.selfServicePrice ?? menuItem.price;
    priceSource = "SELF_SERVICE";
  }

  else if (
    premiumPriceInclusive &&
    order.orderType === "DINE_IN" &&
    order.tableNo
  ) {
    const table = await prisma.table.findUnique({
      where: { name: order.tableNo },
      select: { isPremium: true }
    });

    if (table?.isPremium) {
      finalPrice = menuItem.premiumPrice ?? menuItem.price;
      priceSource = "PREMIUM";
    }
  }

  const item = await addItemToOrder({
    orderId,
    menuItemId,
    qty,
    price: finalPrice,
    isParcelOrigin: isParcel,
    priceSource,
  });

  res.json(item);
});

app.post("/orders/:orderId/custom-items", async (req, res) => {
  const { orderId } = req.params;
  const { name, price, qty } = req.body;

  await assertPosEditableOrder(orderId);

  if (!name || !price || !qty || qty <= 0) {
    return res.status(400).json({
      error: "Invalid custom item input",
    });
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
  });

  if (!order) {
    return res.status(404).json({
      error: "Order not found",
    });
  }

  const item = await prisma.orderItem.create({
    data: {
      orderId,
      menuItemId: null,
      customName: name,
      qty,
      price,
      priceSource: "NORMAL",
    },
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
    const orderItem = await prisma.orderItem.findUnique({
      where: { id: orderItemId },
      include: {
        menuItem: true,
      },
    });

    if (!orderItem) {
      return res.status(404).json({ error: "Order item not found" });
    }

    if (orderItem.menuItem && !orderItem.menuItem.isEnabled) {
      return res.status(400).json({ error: "Menu item is disabled" });
    }

    const result = await updateOrderItemQty({
      orderItemId,
      delta,
    });

    res.json(result);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.delete("/orders/items/:orderItemId", async (req, res) => {
  const { orderItemId } = req.params;

  try {
    const orderItem = await prisma.orderItem.findUnique({
      where: { id: orderItemId },
    });

    if (!orderItem) {
      return res.status(404).json({ error: "Order item not found" });
    }

    await assertPosEditableOrder(orderItem.orderId);

    const cookedAgg = await prisma.kitchenItem.aggregate({
      where: {
        orderItemId: orderItem.id,
        status: { not: "CANCELLED" },
      },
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

        if (!lastTicket) {
          return res.status(400).json({ error: "No kitchen ticket found" });
        }

        await prisma.kitchenItem.create({
          data: {
            kitchenId: lastTicket.id,
            orderItemId: orderItem.id,
            qty: remaining,
            status: "CANCELLED",
          },
        });
      }

      await prisma.orderItem.update({
        where: { id: orderItem.id },
        data: { qty: cookedQty },
      });

      return res.json({ cancelledRemaining: true });
    }

    await prisma.orderItem.delete({
      where: { id: orderItemId },
    });

    res.json({ removed: true });

  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.delete("/orders/:orderId/items", async (req, res) => {
  const { orderId } = req.params;

  try {
    await assertPosEditableOrder(orderId);

    await prisma.orderItem.deleteMany({
      where: { orderId },
    });

    res.json({ success: true });
  } catch (e: any) {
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

// app.get("/orders/:orderId/bill", async (req, res) => {
//   const { orderId } = req.params;

//   try {
//     const bill = await prisma.bill.findFirst({
//       where: {
//         orderId,
//         status: { not: "CANCELLED" },
//       },
//       orderBy: { createdAt: "desc" },
//     });

//     if (!bill) return res.json(null);

//     const recalculated = await recalculateBill(bill.id);

//     res.json(recalculated);
//   } catch (e: any) {
//     res.status(400).json({ error: e.message });
//   }
// });

app.get("/orders/:orderId/bill", async (req, res) => {
  const { orderId } = req.params;

  try {
    const bill = await prisma.bill.findFirst({
      where: {
        orderId,
        status: { not: "CANCELLED" },
      },
      orderBy: { createdAt: "desc" },
      include: {
        addons: { include: { type: true } },
        payments: true,
      },
    });

    res.json(bill ?? null);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/orders/:orderId/cancel", async (req, res) => {
  const { orderId } = req.params;
  const reason = req.body?.reason ?? "Cancelled";

  try {
    const o = await cancelOrder(orderId, reason);
    res.json(o);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.get("/orders/today", async (_req, res) => {
  const now = new Date();

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const yesterdayStart = new Date(todayStart);
  yesterdayStart.setDate(yesterdayStart.getDate() - 1);

  const orders = await prisma.order.findMany({
    where: {
      createdAt: {
        gte: yesterdayStart,
        lt: now,
      },
    },
    include: {
      items: true,
    },
  });

  const isToday = (d: Date) => d >= todayStart;

  const todayOrders = orders
    .filter(o => isToday(o.createdAt))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const yesterdayOrders = orders
    .filter(
      o =>
        !isToday(o.createdAt) &&
        !["COMPLETED", "CANCELLED", "MERGED"].includes(o.status)
    )
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const sorted = [...todayOrders, ...yesterdayOrders];

  /*
  ─────────────────────────────────────────────
  SEQUENCE COUNTER LOGIC DISABLED
  ─────────────────────────────────────────────

  const todayCounters: Record<string, number> = {
    DINE_IN: 0,
    QO: 0,
    DELIVERY: 0,
  };

  const yesterdayCounters: Record<string, number> = {
    DINE_IN: 0,
    QO: 0,
    DELIVERY: 0,
  };

  const result = sorted.map(order => {
    if (isToday(order.createdAt)) {
      todayCounters[order.orderType]++;
      return {
        ...order,
        sequence: todayCounters[order.orderType],
      };
    } else {
      yesterdayCounters[order.orderType]++;
      return {
        ...order,
        sequence: `H${yesterdayCounters[order.orderType]}`,
      };
    }
  });

  res.json(result);
  */

  res.json(sorted);
});

app.patch("/orders/:orderId/qo-price-mode", async (req, res) => {
  const { orderId } = req.params;
  const { qoPriceMode } = req.body;

  const allowed = ["NORMAL", "PARCEL", "PREMIUM", "SELF_SERVICE"];

  if (!allowed.includes(qoPriceMode)) {
    return res.status(400).json({
      error: "Invalid qoPriceMode",
    });
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
  });

  if (!order) {
    return res.status(404).json({
      error: "Order not found",
    });
  }

  if (order.orderType !== "QO") {
    return res.status(400).json({
      error: "qoPriceMode only allowed for QO orders",
    });
  }

  const updated = await prisma.order.update({
    where: { id: orderId },
    data: { qoPriceMode },
  });

  res.json(updated);
});

app.patch("/orders/:orderId/assignments", async (req, res) => {
  const { orderId } = req.params;
  const { cashierId, waiterId } = req.body;

  const order = await prisma.order.findUnique({
    where: { id: orderId },
  });

  if (!order) {
    return res.status(404).json({
      error: "Order not found",
    });
  }

  try {
    await prisma.$transaction(async (tx) => {

      if (cashierId) {
        await tx.orderAssignment.upsert({
          where: {
            orderId_role: {
              orderId,
              role: "CASHIER",
            },
          },
          update: { userId: cashierId },
          create: {
            orderId,
            userId: cashierId,
            role: "CASHIER",
          },
        });
      }

      if (waiterId) {
        await tx.orderAssignment.upsert({
          where: {
            orderId_role: {
              orderId,
              role: "WAITER",
            },
          },
          update: { userId: waiterId },
          create: {
            orderId,
            userId: waiterId,
            role: "WAITER",
          },
        });
      }

    });

    const assignments = await prisma.orderAssignment.findMany({
      where: { orderId },
      include: { user: true },
    });

    res.json(assignments);

  } catch (e: any) {
    res.status(400).json({
      error: e.message,
    });
  }
});

app.post("/orders/merge", async (req, res) => {
  const { sourceOrderId, targetOrderId } = req.body;

  if (!sourceOrderId || !targetOrderId) {
    return res.status(400).json({
      error: "sourceOrderId and targetOrderId required",
    });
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

// ───── BILL MANAGEMENT ─────

// app.post("/orders/:orderId/bill", async (req, res) => {
//   const { orderId } = req.params;

//   try {
//     const bill = await createBillFromOrder(orderId);
//     res.json(bill);
//   } catch (e: any) {
//     res.status(400).json({ error: e.message });
//   }
// });

app.post("/orders/:orderId/bill", async (req, res) => {
  const { orderId } = req.params;

  try {
    const existing = await prisma.bill.findFirst({
      where: {
        orderId,
        status: { in: ["UNPAID", "PAID"] },
      },
      orderBy: { createdAt: "desc" },
    });

    if (existing) {
      return res.json(existing);
    }

    await mergeMappedParcelBeforeBilling(orderId);
    const bill = await createBillFromOrder(orderId);
    res.json(bill);

  } catch (e: any) {
    const existing = await prisma.bill.findFirst({
      where: {
        orderId,
        status: { in: ["UNPAID", "PAID"] },
      },
      orderBy: { createdAt: "desc" },
    });

    if (existing) {
      return res.json(existing);
    }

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

app.post("/bills/:billId/print", async (req, res) => {
  const { billId } = req.params;
  res.json({ status: "PRINT_REQUESTED" });
  printReceipt({ billId }).catch(console.error);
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

// ───── BILL ADDON MANAGEMENT ─────

app.post("/bills/:billId/addons", async (req, res) => {
  const { billId } = req.params;
  const { typeId } = req.body;

  try {
    const bill = await addAddonToBill(billId, typeId);
    res.json(bill);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.delete("/bills/addons/:addonId", async (req, res) => {
  const { addonId } = req.params;

  try {
    const bill = await removeAddonFromBill(addonId);
    res.json(bill);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.patch("/bills/addons/:addonId", async (req, res) => {
  const { addonId } = req.params;
  const { quantity } = req.body;

  try {
    const bill = await setAddonQuantity(addonId, quantity);
    res.json(bill);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.patch("/bills/:billId/addons", async (req, res) => {
  const { billId } = req.params;
  const { typeId, delta } = req.body;

  try {
    if (!typeId || typeof delta !== "number") {
      return res.status(400).json({ error: "typeId and delta required" });
    }

    const existing = await prisma.billAddon.findFirst({
      where: { billId, typeId },
    });

    if (!existing && delta < 0) {
      return res.json({ ok: true });
    }

    if (!existing && delta > 0) {
      const type = await prisma.addonType.findUnique({
        where: { id: typeId },
      });
      if (!type) throw new Error("Addon type not found");

      await prisma.billAddon.create({
        data: {
          billId,
          typeId,
          quantity: 1,
          amount: type.amount,
        },
      });
    }

    if (existing) {
      const newQty = existing.quantity + delta;

      if (newQty <= 0) {
        await prisma.billAddon.delete({
          where: { id: existing.id },
        });
      } else {
        await prisma.billAddon.update({
          where: { id: existing.id },
          data: { quantity: newQty },
        });
      }
    }

    const updated = await recalculateBill(billId);
    res.json(updated);

  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ───── ADDON TYPES MANAGEMENT ─────

app.get("/addon-types", async (_req, res) => {
  try {
    const list = await getAddonTypes();
    res.json(list);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.get("/addon-types/all", async (_req, res) => {
  try {
    const list = await getAllAddonTypes();
    res.json(list);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/addon-types", async (req, res) => {
  try {
    const { name, amount } = req.body;

    const addon = await createAddonType(name, Number(amount));
    res.json(addon);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.patch("/addon-types/reorder", async (req, res) => {
  try {
    await reorderAddonTypes(req.body);
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.patch("/addon-types/:id", async (req, res) => {
  try {
    const addon = await updateAddonType(req.params.id, req.body);
    res.json(addon);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.delete("/addon-types/:id", async (req, res) => {
  try {
    await deleteAddonType(req.params.id);
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ───── MENU CATEGORY MANAGEMENT ─────

app.post("/categories", async (req, res) => {
  try {
    const { name } = req.body;  

    if (!name || !name.trim()) {
      return res.status(400).json({ error: "Name required" });
    }

    const existing = await prisma.category.findUnique({
      where: { name: name.trim() },
    });

    if (existing) {
      return res.status(400).json({ error: "Category already exists" });
    }

    const category = await prisma.category.create({
      data: { name: name.trim() },
    });

    res.json(category);
  } catch (err) {
    res.status(500).json({ error: "Failed to create category" });
  }
});

app.get("/categories", async (_req, res) => {
  try {
    const categories = await prisma.category.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    });

    res.json(categories);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch categories" });
  }
});

app.put("/categories/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { name, isActive } = req.body;

    const updated = await prisma.category.update({
      where: { id },
      data: {
        ...(name !== undefined && { name: name.trim() }),
        ...(isActive !== undefined && { isActive }),
      },
    });

    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: "Failed to update category" });
  }
});

app.delete("/categories/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const usageCount = await prisma.menuItem.count({
      where: { categoryId: id, isActive: true },
    });

    if (usageCount > 0) {
      return res.status(400).json({
        error: "Cannot delete category. It is used by menu items.",
      });
    }

    await prisma.category.update({
      where: { id },
      data: { isActive: false },
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: "Failed to delete category" });
  }
});

// ───── MENU MANAGEMENT ─────

app.post("/menu/items", async (req, res) => {
  const {
    name,
    price,
    parcelPrice,
    premiumPrice,
    selfServicePrice,
    session,
    categoryId,
    isEnabled = true,
  } = req.body;

  if (!name || price <= 0 || !session || !categoryId) {
    return res.status(400).json({ error: "Invalid input" });
  }

  const category = await prisma.category.findUnique({
    where: { id: categoryId },
  });

  if (!category || !category.isActive) {
    return res.status(400).json({ error: "Invalid category" });
  }

  const lastItem = await prisma.menuItem.findFirst({
    orderBy: { serialNo: "desc" },
    select: { serialNo: true },
  });

  const nextSerialNo = lastItem ? lastItem.serialNo + 1 : 1;
  const finalParcelPrice = parcelPrice !== undefined ? parcelPrice : price;
  const finalPremiumPrice = premiumPrice !== undefined ? premiumPrice : price;
  const finalSelfServicePrice = selfServicePrice !== undefined ? selfServicePrice : price;

  const item = await prisma.menuItem.create({
    data: {
      serialNo: nextSerialNo,
      name: name.trim(),
      price,
      parcelPrice: finalParcelPrice,
      premiumPrice: finalPremiumPrice,
      selfServicePrice: finalSelfServicePrice,
      session,
      isEnabled,
      categoryId,
    },
    include: { category: true },
  });

  await prisma.auditLog.create({
    data: {
      action: "CREATE_MENU_ITEM",
      entityId: item.id,
      reason: `Menu item created: ${item.name} (#${item.serialNo})`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "MENU_ITEM",
    entityId: item.id,
    action: "CREATE",
    payload: item,
  });

  res.json(item);
});

app.patch("/menu/items/:id", async (req, res) => {
  const { id } = req.params;
  const { name, price, parcelPrice, premiumPrice, selfServicePrice, session, categoryId } = req.body;

  const existing = await prisma.menuItem.findUnique({
    where: { id },
  });

  if (!existing) {
    return res.status(404).json({ error: "Menu item not found" });
  }

  if (categoryId !== undefined) {
    const category = await prisma.category.findUnique({
      where: { id: categoryId },
    });

    if (!category || !category.isActive) {
      return res.status(400).json({ error: "Invalid category" });
    }
  }

  let updatedParcelPrice = existing.parcelPrice;

  if (price !== undefined) {
    if (existing.parcelPrice === existing.price) {
      updatedParcelPrice = price;
    }
  }

  if (parcelPrice !== undefined) {
    updatedParcelPrice = parcelPrice;
  }

  let updatedPremiumPrice = existing.premiumPrice;

  if (price !== undefined) {
    if (existing.premiumPrice === existing.price) {
      updatedPremiumPrice = price;
    }
  }

  if (premiumPrice !== undefined) {
    updatedPremiumPrice = premiumPrice;
  }

  let updatedSelfServicePrice = existing.selfServicePrice;

  if (price !== undefined) {
    if (existing.selfServicePrice === existing.price) {
      updatedSelfServicePrice = price;
    }
  }

  if (selfServicePrice !== undefined) {
    updatedSelfServicePrice = selfServicePrice;
  }

  const item = await prisma.menuItem.update({
    where: { id },
    data: {
      ...(name !== undefined && { name: name.trim() }),
      ...(price !== undefined && { price }),
      ...(session !== undefined && { session }),
      ...(categoryId !== undefined && { categoryId }),
      parcelPrice: updatedParcelPrice,
      premiumPrice: updatedPremiumPrice,
      selfServicePrice: updatedSelfServicePrice,
    },
    include: { category: true },
  });

  await prisma.auditLog.create({
    data: {
      action: "UPDATE_MENU_ITEM",
      entityId: item.id,
      reason: `Menu item updated: ${item.name}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "MENU_ITEM",
    entityId: item.id,
    action: "UPDATE",
    payload: item,
  });

  res.json(item);
});

app.patch("/menu/items/:id/enable", async (req, res) => {
  const { id } = req.params;
  const { isEnabled } = req.body;

  const item = await prisma.menuItem.update({
    where: { id },
    data: { isEnabled },
    include: { category: true },
  });

  await prisma.auditLog.create({
    data: {
      action: isEnabled ? "ENABLE_MENU_ITEM" : "DISABLE_MENU_ITEM",
      entityId: item.id,
      reason: `${isEnabled ? "Enabled" : "Disabled"} ${item.name}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "MENU_ITEM",
    entityId: item.id,
    action: isEnabled ? "ENABLE" : "DISABLE",
    payload: item,
  });

  res.json(item);
});

app.patch("/menu/items/:id/sessionOverride", async (req, res) => {
  const { id } = req.params;
  const { sessionOverride } = req.body;

  const item = await prisma.menuItem.update({
    where: { id },
    data: { sessionOverride },
    include: { category: true },
  });

  await prisma.auditLog.create({
    data: {
      action: "UPDATE_MENU_ITEM_SESSION_OVERRIDE",
      entityId: item.id,
      reason: `Session override updated`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "MENU_ITEM",
    entityId: item.id,
    action: "UPDATE_SESSION_OVERRIDE",
    payload: item,
  });

  res.json(item);
});

app.get("/menu/items", async (_req, res) => {
  await autoSwitchSession().catch(() => {});

  const activeSession = await prisma.session.findFirst({
    where: { isActive: true },
  });

  const where: any = {
    isEnabled: true,
    isActive: true,
  };

  if (activeSession) {
    where.OR = [
      { session: activeSession.name },
      { sessionOverride: true },
    ];
  }

  const items = await prisma.menuItem.findMany({
    where,
    orderBy: { name: "asc" },
    include: { category: true },
  });

  res.json(items);
});

app.get("/menu/items/all", async (_req, res) => {
  const items = await prisma.menuItem.findMany({
    where: { isActive: true },
    orderBy: { serialNo: "asc" },
    include: { category: true },
  });

  res.json(items);
});

app.delete("/menu/items/:id", async (req, res) => {
  const { id } = req.params;

  const item = await prisma.menuItem.update({
    where: { id },
    data: {
      isActive: false,
      isEnabled: false,
    },
    include: { category: true },
  });

  await prisma.auditLog.create({
    data: {
      action: "DELETE_MENU_ITEM",
      entityId: item.id,
      reason: `Menu item soft deleted`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "MENU_ITEM",
    entityId: item.id,
    action: "DELETE",
    payload: item,
  });

  res.json({
    message: "Menu item disabled (soft deleted)",
    item,
  });
});

app.get("/external/menu-map", async (_req, res) => {
  const data = await getExternalMenuMappings();
  res.json(data);
});

app.post("/external/menu-map", async (req, res) => {
  const { menuItemId, platform, externalItemIds } = req.body;

  if (!menuItemId || !platform || !Array.isArray(externalItemIds)) {
    return res.status(400).json({
      error: "Invalid payload",
    });
  }

  try {
    const result = await saveExternalMenuMapping({
      menuItemId,
      platform,
      externalItemIds,
    });

    res.json(result);
  } catch (e: any) {
    res.status(400).json({
      error: e.message,
    });
  }
});

// ───── SESSION MANAGEMENT ─────

app.get("/sessions/current", async (_req, res) => {
  const session = await prisma.session.findFirst({
    where: { isActive: true, isDeleted: false },
  });

  res.json(session);
});

app.get("/sessions/all", async (_req, res) => {
  const sessions = await prisma.session.findMany({
    where: { isDeleted: false },
    orderBy: { createdAt: "asc" },
  });

  res.json(sessions);
});

app.get("/sessions", async (_req, res) => {
  const sessions = await prisma.session.findMany({
    where: { isDeleted: false },
    orderBy: { createdAt: "asc" },
  });

  res.json(sessions);
});

app.post("/sessions", async (req, res) => {
  const { name, startTime, endTime } = req.body;

  if (await isAutoSessionEnabled()) {
    return res.status(403).json({
      error:
        "Auto session is enabled, Please disable it to create/edit manual sessions",
    });
  }

  if (!name || !name.trim()) {
    return res.status(400).json({
      error: "Session name required",
    });
  }

  if (
    (startTime && !/^\d{2}:\d{2}$/.test(startTime)) ||
    (endTime && !/^\d{2}:\d{2}$/.test(endTime))
  ) {
    return res.status(400).json({
      error: "Invalid time format (HH:mm required)",
    });
  }

  if (startTime && endTime && startTime === endTime) {
    return res.status(400).json({
      error: "Start time and end time cannot be same",
    });
  }

  if (startTime && endTime) {
    const conflict = await hasSessionConflict(null, startTime, endTime);

    if (conflict) {
      return res.status(400).json({
        error: `Session timing conflicts with "${conflict.name}" (${conflict.startTime} - ${conflict.endTime})`,
      });
    }
  }

  try {
    const session = await prisma.session.create({
      data: {
        name: name.trim(),
        ...(startTime && { startTime }),
        ...(endTime && { endTime }),
      },
    });

    await prisma.auditLog.create({
      data: {
        action: "CREATE_SESSION",
        entityId: session.id,
        reason: `Session created: ${session.name}`,
        performedByUserId: getCurrentUserId(),
      },
    });

    await pushOutbox({
      entityType: "SESSION",
      entityId: session.id,
      action: "CREATE",
      payload: session,
    });

    res.json(session);
  } catch (err: any) {
    if (err.code === "P2002") {
      return res.status(409).json({
        error: "Session already exists",
      });
    }

    res.status(500).json({
      error: "Failed to create session",
    });
  }
});

app.patch("/sessions/:id", async (req, res) => {
  const { id } = req.params;
  const { name, startTime, endTime } = req.body;

  if (await isAutoSessionEnabled()) {
    return res.status(403).json({
      error:
        "Auto session is enabled, Please disable it to create/edit manual sessions",
    });
  }

  const existing = await prisma.session.findUnique({
    where: { id },
  });

  if (!existing || existing.isDeleted) {
    return res.status(404).json({
      error: "Session not found",
    });
  }

  if (existing.isActive) {
    return res.status(400).json({
      error: "Cannot edit active session",
    });
  }

  if (name !== undefined && !name.trim()) {
    return res.status(400).json({
      error: "Session name required",
    });
  }

  if (
    (startTime !== undefined && !/^\d{2}:\d{2}$/.test(startTime)) ||
    (endTime !== undefined && !/^\d{2}:\d{2}$/.test(endTime))
  ) {
    return res.status(400).json({
      error: "Invalid time format (HH:mm required)",
    });
  }

  if (
    startTime !== undefined &&
    endTime !== undefined &&
    startTime === endTime
  ) {
    return res.status(400).json({
      error: "Start time and end time cannot be same",
    });
  }

  if (startTime !== undefined && endTime !== undefined) {
    const conflict = await hasSessionConflict(id, startTime, endTime);

    if (conflict) {
      return res.status(400).json({
        error: `Session timing conflicts with "${conflict.name}" (${conflict.startTime} - ${conflict.endTime})`,
      });
    }
  }

  const session = await prisma.session.update({
    where: { id },
    data: {
      ...(name !== undefined && { name: name.trim() }),
      ...(startTime !== undefined && { startTime }),
      ...(endTime !== undefined && { endTime }),
    },
  });

  await prisma.auditLog.create({
    data: {
      action: "UPDATE_SESSION",
      entityId: session.id,
      reason: `Session updated: ${session.name}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "SESSION",
    entityId: session.id,
    action: "UPDATE",
    payload: session,
  });

  res.json(session);
});

app.delete("/sessions/:id", async (req, res) => {
  const { id } = req.params;

  const session = await prisma.session.findUnique({
    where: { id },
  });

  if (!session || session.isDeleted) {
    return res.status(404).json({
      error: "Session not found",
    });
  }

  if (session.isActive) {
    return res.status(400).json({
      error: "Cannot delete active session",
    });
  }

  const deleted = await prisma.session.update({
    where: { id },
    data: { isDeleted: true },
  });

  await prisma.auditLog.create({
    data: {
      action: "DELETE_SESSION",
      entityId: deleted.id,
      reason: `Session deleted: ${deleted.name}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "SESSION",
    entityId: deleted.id,
    action: "DELETE",
    payload: deleted,
  });

  res.json({
    message: "Session deleted (soft)",
    session: deleted,
  });
});

app.post("/sessions/switch", async (req, res) => {
  const { name } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({
      error: "Session name required",
    });
  }

  const existing = await prisma.session.findUnique({
    where: { name: name.trim() },
  });

  if (existing?.isDeleted) {
    return res.status(400).json({
      error: "Cannot activate deleted session",
    });
  }

  await prisma.session.updateMany({
    where: { isActive: true },
    data: { isActive: false },
  });

  const session = await prisma.session.upsert({
    where: { name: name.trim() },
    update: { isActive: true },
    create: {
      name: name.trim(),
      isActive: true,
    },
  });

  await prisma.auditLog.create({
    data: {
      action: "SWITCH_SESSION",
      entityId: session.id,
      reason: `Session activated: ${session.name}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "SESSION",
    entityId: session.id,
    action: "ACTIVATE",
    payload: session,
  });

  res.json(session);
});

app.post("/sessions/deactivate-all", async (_req, res) => {
  const result = await prisma.session.updateMany({
    where: { isActive: true },
    data: { isActive: false },
  });

  await prisma.auditLog.create({
    data: {
      action: "DEACTIVATE_ALL_SESSIONS",
      entityId: "ALL",
      reason: `All sessions deactivated (${result.count})`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "SESSION",
    entityId: "ALL",
    action: "DEACTIVATE_ALL",
    payload: { count: result.count },
  });

  res.json({
    message: "All sessions deactivated",
    deactivatedCount: result.count,
  });
});

// ───── TABLE MANAGEMENT ─────

app.post("/tables", async (req, res) => {
  const { name, capacity, isPremium, categoryId } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({
      error: "Table name required",
    });
  }

  try {
    const cleanCategoryId =
      categoryId && typeof categoryId === "string" && categoryId.trim() !== ""
        ? categoryId
        : null;

    if (cleanCategoryId) {
      const category = await prisma.tableCategory.findUnique({
        where: { id: cleanCategoryId },
      });

      if (!category || !category.isActive) {
        return res.status(400).json({
          error: "Invalid or inactive category",
        });
      }
    }

    const table = await prisma.table.create({
      data: {
        name: name.trim(),
        capacity,
        isPremium: isPremium ?? false,
        categoryId: cleanCategoryId,
      },
      include: {
        category: true,
      },
    });

    return res.json(table);
  } catch (err: any) {
    if (err.code === "P2002") {
      return res.status(409).json({
        error: "Table name already exists",
      });
    }

    console.error("Create table failed", err);
    return res.status(500).json({
      error: "Failed to create table",
    });
  }
});

app.patch("/tables/:id", async (req, res) => {
  const { id } = req.params;
  const { name, capacity, isPremium, categoryId } = req.body;

  const existing = await prisma.table.findUnique({
    where: { id },
  });

  if (!existing) {
    return res.status(404).json({
      error: "Table not found",
    });
  }

  try {
    let cleanCategoryId = undefined;

    if (categoryId !== undefined) {
      cleanCategoryId =
        categoryId &&
        typeof categoryId === "string" &&
        categoryId.trim() !== ""
          ? categoryId
          : null;

      if (cleanCategoryId !== null) {
        const category = await prisma.tableCategory.findUnique({
          where: { id: cleanCategoryId },
        });

        if (!category || !category.isActive) {
          return res.status(400).json({
            error: "Invalid or inactive category",
          });
        }
      }
    }

    const table = await prisma.table.update({
      where: { id },
      data: {
        ...(name && { name: name.trim() }),
        ...(capacity !== undefined && { capacity }),
        ...(isPremium !== undefined && { isPremium }),
        ...(cleanCategoryId !== undefined && {
          categoryId: cleanCategoryId,
        }),
      },
      include: {
        category: true,
      },
    });

    res.json(table);
  } catch (err: any) {
    if (err.code === "P2002") {
      return res.status(409).json({
        error: "Table name already exists",
      });
    }

    console.error("Update table failed", err);
    res.status(500).json({
      error: "Failed to update table",
    });
  }
});

app.delete("/tables/:id", async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.table.findUnique({
    where: { id },
  });

  if (!existing) {
    return res.status(404).json({ error: "Table not found" });
  }

  if (existing.status !== "FREE") {
    return res.status(400).json({
      error: "Only FREE tables can be deleted",
    });
  }

  const table = await prisma.table.update({
    where: { id },
    data: {
      isActive: false,
      status: "MAINTENANCE",
    },
    include: {
      category: true,
    },
  });

  res.json({
    message: "Table deactivated (soft delete)",
    table,
  });
});

app.patch("/tables/:id/enable", async (req, res) => {
  const { id } = req.params;
  const { isActive } = req.body;

  const table = await prisma.table.update({
    where: { id },
    data: { isActive },
    include: {
      category: true,
    },
  });

  res.json(table);
});

app.get("/tables", async (_req, res) => {
  const tables = await prisma.table.findMany({
    where: { isActive: true },
    include: {
      category: true,
    },
  });

  tables.sort((a, b) => {
    const na = parseInt(a.name.replace(/\D/g, ""), 10);
    const nb = parseInt(b.name.replace(/\D/g, ""), 10);
    return na - nb;
  });

  res.json(tables);
});

app.get("/tables/all", async (_req, res) => {
  const tables = await prisma.table.findMany({
    include: {
      category: true,
    },
  });

  tables.sort((a, b) => {
    const aNum = parseInt(a.name.replace(/\D/g, ""), 10);
    const bNum = parseInt(b.name.replace(/\D/g, ""), 10);

    if (isNaN(aNum) || isNaN(bNum)) {
      return a.name.localeCompare(b.name);
    }

    return aNum - bNum;
  });

  res.json(tables);
});

app.patch("/tables/:id/status", async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const allowedStatuses = [
    "FREE",
    "OCCUPIED",
    "BILLING",
    "MAINTENANCE",
  ];

  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({
      error: "Invalid status",
    });
  }

  const table = await prisma.table.findUnique({
    where: { id },
  });

  if (!table) {
    return res.status(404).json({
      error: "Table not found",
    });
  }

  if (!table.isActive) {
    return res.status(400).json({
      error: "Inactive table cannot change status",
    });
  }

  if (
    status === "MAINTENANCE" &&
    table.status !== "FREE"
  ) {
    return res.status(400).json({
      error: "Only FREE tables can be put into maintenance",
    });
  }

  if (
    status === "FREE" &&
    table.status === "BILLING"
  ) {
    return res.status(400).json({
      error: "Complete billing before freeing table",
    });
  }

  const updatedTable = await prisma.table.update({
    where: { id },
    data: { status },
    include: {
      category: true,
    },
  });

  res.json(updatedTable);
});

// ───── TABLE CATEGORY MANAGEMENT ─────

app.post("/table-categories", async (req, res) => {
  const { name } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({
      error: "Category name required",
    });
  }

  try {
    const category = await prisma.tableCategory.create({
      data: {
        name: name.trim(),
      },
    });

    res.json(category);
  } catch (err: any) {
    if (err.code === "P2002") {
      return res.status(409).json({
        error: "Category already exists",
      });
    }

    console.error("Create table category failed", err);
    res.status(500).json({
      error: "Failed to create category",
    });
  }
});

app.get("/table-categories", async (_req, res) => {
  const categories = await prisma.tableCategory.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
  });

  res.json(categories);
});

app.delete("/table-categories/:id", async (req, res) => {
  const { id } = req.params;

  const category = await prisma.tableCategory.update({
    where: { id },
    data: { isActive: false },
  });

  res.json(category);
});

app.patch("/table-categories/:id", async (req, res) => {
  const { id } = req.params;
  const { name, isActive } = req.body;

  const existing = await prisma.tableCategory.findUnique({
    where: { id },
  });

  if (!existing) {
    return res.status(404).json({
      error: "Category not found",
    });
  }

  if (isActive === false) {
    const tablesUsing = await prisma.table.count({
      where: {
        categoryId: id,
        isActive: true,
      },
    });

    if (tablesUsing > 0) {
      return res.status(400).json({
        error: "Cannot disable category. Tables are still assigned.",
      });
    }
  }

  try {
    const updated = await prisma.tableCategory.update({
      where: { id },
      data: {
        ...(name && { name: name.trim() }),
        ...(isActive !== undefined && { isActive }),
      },
    });

    res.json(updated);
  } catch (err: any) {
    if (err.code === "P2002") {
      return res.status(409).json({
        error: "Category name already exists",
      });
    }

    res.status(500).json({
      error: "Failed to update category",
    });
  }
});

// ───── KITCHEN MANAGEMENT ─────

app.post("/kitchen/send/:orderId", async (req, res) => {
  if (!(await isKitchenEnabled())) {
    return res.json({ skipped: true });
  }

  const { orderId } = req.params;

  const result = await prisma.$transaction(async (tx) => {

    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });

    if (!order) {
      throw new Error("Order not found");
    }

    const previousKitchenItems = await tx.kitchenItem.findMany({
      where: { kitchen: { orderId } },
      select: { orderItemId: true, qty: true },
    });

    const sentQtyMap = new Map<string, number>();
    for (const item of previousKitchenItems) {
      sentQtyMap.set(
        item.orderItemId,
        (sentQtyMap.get(item.orderItemId) ?? 0) + item.qty
      );
    }

    const deltaItems: { orderItemId: string; qty: number }[] = [];

    for (const orderItem of order.items) {
      const alreadySent = sentQtyMap.get(orderItem.id) ?? 0;
      const delta = orderItem.qty - alreadySent;

      if (delta > 0) {
        deltaItems.push({
          orderItemId: orderItem.id,
          qty: delta,
        });
      }
    }

    if (deltaItems.length === 0) {
      return { skipped: true };
    }

    const lastTicket = await tx.kitchenTicket.findFirst({
      where: { orderId },
      orderBy: { seq: "desc" },
      select: { seq: true },
    });

    const ticket = await tx.kitchenTicket.create({
      data: {
        orderId,
        seq: (lastTicket?.seq ?? 0) + 1,
        status: "OPEN",
        isCapNotified: false,
      },
    });

    await tx.kitchenItem.createMany({
      data: deltaItems.map((i) => ({
        kitchenId: ticket.id,
        orderItemId: i.orderItemId,
        qty: i.qty,
        status: "PENDING",
      })),
    });

    await tx.order.update({
      where: { id: orderId },
      data: { status: "CREATED" },
    });

    return { ticketId: ticket.id };
  });

  res.json(result);
});

app.get("/kitchen/orders", async (_req, res) => {
  if (!(await isKitchenEnabled())) {
    return res.json([]);
  }

  const tickets = await prisma.kitchenTicket.findMany({
    where: {
      status: "OPEN",
      order: {
        status: {
          notIn: ["CANCELLED", "COMPLETED", "MERGED"],
        },
      },
    },
    select: {
      id: true,
      seq: true,
      createdAt: true,
      orderId: true,
      order: {
        select: {
          id: true,
          tableNo: true,
          orderType: true,
        },
      },
      items: {
        select: {
          id: true,
          qty: true,
          status: true,
          orderItem: {
            select: {
              id: true,
              isParcelOrigin: true,
              menuItem: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
          },
        },
      },
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  res.json(tickets);
});

app.patch("/kitchen/items/:id/status", async (req, res) => {
  if (!(await isKitchenEnabled())) {
    return res.status(403).json({
      error: "Kitchen module disabled",
    });
  }

  const { id } = req.params;
  const { status } = req.body;

  const allowed = ["PENDING", "PREPARING", "DONE", "CANCELLED"];

  if (!allowed.includes(status)) {
    return res.status(400).json({ error: "Invalid status" });
  }

  const item = await prisma.kitchenItem.update({
    where: { id },
    data: { status },
  });

  await prisma.auditLog.create({
    data: {
      action: "UPDATE_KITCHEN_ITEM_STATUS",
      entityId: item.id,
      reason: `Kitchen item status changed to ${status}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  res.json(item);
});

app.post("/kitchen/ticket/:ticketId/complete", async (req, res) => {
  if (!(await isKitchenEnabled())) {
    return res.status(403).json({ error: "Kitchen module disabled" });
  }

  const { ticketId } = req.params;

  const ticket = await prisma.kitchenTicket.findUnique({
    where: { id: ticketId },
    include: { items: true },
  });

  if (!ticket) {
    return res.status(404).json({ error: "Ticket not found" });
  }

  await prisma.kitchenItem.updateMany({
    where: {
      kitchenId: ticket.id,
      status: { notIn: ["DONE", "CANCELLED"] },
    },
    data: {
      status: "DONE",
    },
  });

  await prisma.kitchenTicket.update({
    where: { id: ticket.id },
    data: {
      status: "COMPLETED",
    },
  });

  const openTickets = await prisma.kitchenTicket.count({
    where: {
      orderId: ticket.orderId,
      status: { not: "COMPLETED" },
    },
  });

  if (!(await hasActiveBill(prisma, ticket.orderId))) {
    await prisma.order.update({
      where: { id: ticket.orderId },
      data: {
        status: openTickets === 0 ? "READY" : "CREATED",
      },
    });
  }

  res.json({
    ticketId: ticket.id,
    orderId: ticket.orderId,
    forced: true,
  });
});

app.patch("/kds/items/:menuItemId", async (req, res) => {
  if (!(await isKitchenEnabled())) {
    return res.status(403).json({
      error: "Kitchen module disabled",
    });
  }

  const { menuItemId } = req.params;
  const { isEnabled } = req.body;

  const item = await setItemAvailability(menuItemId, isEnabled);
  res.json(item);
});

app.get("/kitchen/order/:orderId/summary", async (req, res) => {
  if (!(await isKitchenEnabled())) {
    return res.json({
      orderId: req.params.orderId,
      hasTicket: false,
      totalItems: 0,
      doneItems: 0,
      pendingItems: 0,
      isReady: true,
      isCapNotified: false,
    });
  }

  const { orderId } = req.params;

  const tickets = await prisma.kitchenTicket.findMany({
    where: {
      orderId,
      status: { not: "CANCELLED" },
    },
    include: { items: true },
    orderBy: { seq: "asc" },
  });

  if (tickets.length === 0) {
    return res.json({
      orderId,
      hasTicket: false,
      totalItems: 0,
      doneItems: 0,
      pendingItems: 0,
      isReady: false,
      isCapNotified: false,
    });
  }

  const activeTickets = tickets.filter(
    t => t.status !== "COMPLETED"
  );

  const activeItems = activeTickets.flatMap(t => t.items);

  const pendingItems = activeItems.filter(
    i => i.status === "PENDING" || i.status === "PREPARING"
  ).length;

  const doneItems = activeItems.filter(
    i => i.status === "DONE"
  ).length;

  const activeTicket =
    activeTickets[activeTickets.length - 1] ?? null;

  res.json({
    orderId,
    hasTicket: true,
    totalItems: activeItems.length,
    doneItems,
    pendingItems,
    isReady: pendingItems === 0,
    isCapNotified: activeTicket?.isCapNotified ?? false,
  });
});

app.post("/kitchen/order/:orderId/notify-captain", async (req, res) => {
  if (!(await isKitchenEnabled())) {
    return res.status(403).json({
      error: "Kitchen module disabled",
    });
  }

  const { orderId } = req.params;

  const ticket = await prisma.kitchenTicket.findFirst({
    where: { orderId },
    orderBy: { seq: "desc" },
  });

  if (!ticket) {
    return res.status(404).json({
      error: "No kitchen ticket found for order",
    });
  }

  if (ticket.isCapNotified) {
    return res.json({
      orderId,
      ticketId: ticket.id,
      alreadyNotified: true,
    });
  }

  await prisma.kitchenTicket.update({
    where: { id: ticket.id },
    data: { isCapNotified: true },
  });

  await prisma.auditLog.create({
    data: {
      action: "NOTIFY_CAPTAIN",
      entityId: ticket.id,
      reason: "Captain notified from kitchen",
      performedByUserId: getCurrentUserId(),
    },
  });

  res.json({
    orderId,
    ticketId: ticket.id,
    notified: true,
  });
});

app.post("/kitchen/complete-all", async (_req, res) => {
  if (!(await isKitchenEnabled())) {
    return res.status(403).json({
      error: "Kitchen module disabled",
    });
  }

  const tickets = await prisma.kitchenTicket.findMany({
    where: { status: "OPEN" },
  });

  for (const ticket of tickets) {
    await prisma.$transaction(async (tx) => {
      await tx.kitchenItem.updateMany({
        where: {
          kitchenId: ticket.id,
          status: { notIn: ["DONE", "CANCELLED"] },
        },
        data: { status: "DONE" },
      });

      await tx.kitchenTicket.update({
        where: { id: ticket.id },
        data: {
          status: "COMPLETED",
          isCapNotified: true,
        },
      });

      await tx.order.update({
        where: { id: ticket.orderId },
        data: { status: "READY" },
      });

      await tx.auditLog.create({
        data: {
          action: "FORCE_COMPLETE_KITCHEN_TICKET",
          entityId: ticket.id,
          reason: "Manual bulk completion",
          performedByUserId: getCurrentUserId(),
        },
      });
    });
  }

  res.json({
    completedTickets: tickets.length,
  });
});

app.post("/kitchen/ticket/:ticketId/cancel", async (req, res) => {
  if (!(await isKitchenEnabled())) {
    return res.status(403).json({
      error: "Kitchen module disabled",
    });
  }

  const { ticketId } = req.params;
  const { reason } = req.body;

  if (!reason) {
    return res.status(400).json({
      error: "Cancel reason required",
    });
  }

  const ticket = await prisma.kitchenTicket.findUnique({
    where: { id: ticketId },
    include: { items: true },
  });

  if (!ticket) {
    return res.status(404).json({
      error: "Kitchen ticket not found",
    });
  }

  if (ticket.status === "CANCELLED") {
    return res.json({
      ticketId,
      alreadyCancelled: true,
    });
  }

  await prisma.$transaction(async (tx) => {
    await tx.kitchenItem.updateMany({
      where: {
        kitchenId: ticket.id,
        status: { notIn: ["DONE", "CANCELLED"] },
      },
      data: {
        status: "CANCELLED",
      },
    });

    await tx.kitchenTicket.update({
      where: { id: ticket.id },
      data: {
        status: "CANCELLED",
      },
    });

    const openTickets = await tx.kitchenTicket.count({
      where: {
        orderId: ticket.orderId,
        status: { notIn: ["COMPLETED", "CANCELLED", "MERGED"] },
      },
    });

    await tx.order.update({
      where: { id: ticket.orderId },
      data: {
        status: openTickets === 0 ? "CREATED" : "CREATED",
      },
    });

    await tx.auditLog.create({
      data: {
        action: "CANCEL_KITCHEN_TICKET",
        entityId: ticket.id,
        reason,
        performedByUserId: getCurrentUserId(),
      },
    });
  });

  res.json({
    ticketId,
    orderId: ticket.orderId,
    cancelled: true,
  });
});

// ───── REFUND MANAGEMENT ─────

app.post("/orders/:orderId/refund", async (req, res) => {
  try {
    const refund = await refundOrder({
      orderId: req.params.orderId,
      billId: req.body.billId,
      amount: req.body.amount,
      mode: req.body.mode,
      reason: req.body.reason,
    });

    res.json(refund);
  } catch (e: any) {
    res.status(400).json({
      error: e.message ?? "Refund failed",
    });
  }
});

app.get("/orders/:orderId/refunds", async (req, res) => {
  try {
    const refunds = await prisma.refund.findMany({
      where: {
        orderId: req.params.orderId,
      },
      orderBy: {
        createdAt: "asc",
      },
    });

    res.json(refunds);
  } catch (e: any) {
    res.status(400).json({
      error: e.message ?? "Failed to fetch refunds",
    });
  }
});

app.get("/refunds/history", async (req, res) => {
  try {
    const days =
      req.query.days && Number(req.query.days) > 0
        ? Number(req.query.days)
        : 30;

    const page =
      req.query.page && Number(req.query.page) > 0
        ? Number(req.query.page)
        : 1;

    const limit =
      req.query.limit && Number(req.query.limit) > 0
        ? Number(req.query.limit)
        : 20;

    const result = await getOrderHistoryForRefunds({
      days,
      page,
      limit,
    });

    res.json(result);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ───── DASHBOARD MANAGEMENT ─────

app.post("/day-close", async (_req, res) => {
  try {
    const report = await closeDay(new Date());
    res.json(report);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.get("/dashboard/summary", async (_req, res) => {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const bills = await prisma.bill.findMany({
    where: {
      createdAt: { gte: todayStart },
      status: "PAID",
    },
  });

  const salesSummary = bills.reduce(
    (a, b) => {
      a.gross += b.total;
      a.net += b.total;
      return a;
    },
    { gross: 0, refund: 0, net: 0, cash: 0, upi: 0, card: 0 }
  );

  const payments = await prisma.payment.findMany({
    where: { createdAt: { gte: todayStart } },
  });

  payments.forEach(p => {
    if (p.amount > 0) {
      if (p.mode === "CASH") salesSummary.cash += p.amount;
      if (p.mode === "UPI") salesSummary.upi += p.amount;
      if (p.mode === "CARD") salesSummary.card += p.amount;
    }
  });

  const refundsAgg = await prisma.refund.aggregate({
    where: { createdAt: { gte: todayStart } },
    _sum: { amount: true },
  });

  salesSummary.refund = refundsAgg._sum.amount ?? 0;
  salesSummary.net -= salesSummary.refund;

  const lastDayClose = await prisma.dayClose.findFirst({
    orderBy: { date: "desc" },
  });

  const audits = await prisma.auditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 30,
  });

  res.json({
    date: todayStart,
    sales: salesSummary,
    lastDayClose,
    audits,
  });
});

app.get("/dashboard/sales-graph", async (_req, res) => {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const payments = await prisma.payment.findMany({
    where: {
      createdAt: { gte: todayStart },
      amount: { gt: 0 },
    },
    select: {
      amount: true,
      createdAt: true,
    },
  });

  const buckets: Record<string, number> = {};

  payments.forEach((p) => {
    const hour = p.createdAt.getHours().toString().padStart(2, "0") + ":00";

    if (!buckets[hour]) buckets[hour] = 0;
    buckets[hour] += p.amount;
  });

  const graph = Object.entries(buckets).map(([time, sales]) => ({
    time,
    sales,
  }));

  res.json(graph);
});

app.get("/dashboard/employee-sales", async (_req, res) => {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const bills = await prisma.bill.findMany({
    where: {
      status: "PAID",
      createdAt: { gte: todayStart },
    },
    include: {
      order: {
        include: {
          assignments: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  sequence: true,
                },
              },
            },
          },
        },
      },
    },
  });

  const employeeMap: Record<
    string,
    {
      userId: string;
      name: string;
      sequence: number;
      role: string;
      totalOrders: number;
      totalSales: number;
    }
  > = {};

  bills.forEach((bill) => {
    bill.order.assignments.forEach((a) => {
      const key = `${a.user.id}_${a.role}`;

      if (!employeeMap[key]) {
        employeeMap[key] = {
          userId: a.user.id,
          name: a.user.name,
          sequence: a.user.sequence ?? 0,
          role: a.role,
          totalOrders: 0,
          totalSales: 0,
        };
      }

      employeeMap[key].totalOrders += 1;
      employeeMap[key].totalSales += bill.total;
    });
  });

  const result = Object.values(employeeMap).sort(
    (a, b) => b.totalSales - a.totalSales
  );

  res.json(result);
});

app.get("/dashboard/top-items", async (_req, res) => {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const items = await prisma.orderItem.groupBy({
    by: ["menuItemId"],
    where: {
      order: {
        createdAt: { gte: todayStart },
        status: { not: "CANCELLED" },
      },
      menuItemId: {
        not: null,
      },
    },
    _sum: {
      qty: true,
    },
    orderBy: {
      _sum: { qty: "desc" },
    },
    take: 10,
  });

  const menuItems = await prisma.menuItem.findMany({
    where: {
      id: {
        in: items.map((i) => i.menuItemId),
      },
    },
    select: {
      id: true,
      name: true,
    },
  });

  const menuMap = Object.fromEntries(
    menuItems.map((m) => [m.id, m.name])
  );

  const result = items.map((i) => ({
    name: menuMap[i.menuItemId!] ?? "Unknown",
    qty: i._sum.qty ?? 0,
  }));

  res.json(result);
});

app.get("/reports/day-closes", async (_req, res) => {
  const list = await prisma.dayClose.findMany({
    orderBy: { date: "desc" },
  });
  res.json(list);
});

app.get("/reports/sales", async (req, res) => {
  const { from, to } = req.query as { from?: string; to?: string };

  const where: any = { status: "PAID" };

  if (from && to) {
    where.createdAt = {
      gte: new Date(from),
      lte: new Date(to),
    };
  }

  const bills = await prisma.bill.findMany({ where });

  const summary = bills.reduce(
    (a, b) => {
      a.gross += b.total;
      a.net += b.total;
      return a;
    },
    { gross: 0, refund: 0, net: 0, cash: 0, upi: 0, card: 0 }
  );

  const refundWhere: any = {};
  if (from && to) {
    refundWhere.createdAt = {
      gte: new Date(from),
      lte: new Date(to),
    };
  }

  const refundsAgg = await prisma.refund.aggregate({
    where: refundWhere,
    _sum: { amount: true },
  });

  summary.refund = refundsAgg._sum.amount ?? 0;
  summary.net -= summary.refund;

  res.json(summary);
});

app.get("/reports/audit", async (_req, res) => {
  const logs = await prisma.auditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  res.json(logs);
});

// ───── REPORT MANAGEMENT ─────

app.get("/reports/orders", async (req, res) => {
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize ?? 50)));

  if (!year || !month) {
    return res.status(400).json({
      error: "year and month are required",
    });
  }

  const { start, end } = getMonthRange(year, month);
  const skip = (page - 1) * pageSize;

  const whereOrders = {
    createdAt: { gte: start, lt: end },
  };

  const [orders, totalOrders] = await prisma.$transaction([
    prisma.order.findMany({
      where: whereOrders,
      orderBy: { createdAt: "desc" },
      skip,
      take: pageSize,
      include: {
        items: true,
        bills: {
          where: { status: "PAID" },
        },
        assignments: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                role: true,
                sequence: true,
              },
            },
          },
        },
      },
    }),

    prisma.order.count({ where: whereOrders }),
  ]);

  const data = orders.map((order) => {
    const paidBill = order.bills[0] ?? null;

    const employees = order.assignments
      .map((a) =>
        a.user
          ? `${a.role}: ${a.user.sequence ?? "-"} - ${a.user.name ?? "-"}`
          : null
      )
      .filter(Boolean)
      .join(", ");

    return {
      ...order,

      subtotal: paidBill?.subtotal ?? 0,
      gstAmount: paidBill?.gstAmount ?? 0,
      totalAmount: paidBill?.total ?? 0,
      employees: employees || null,
    };
  });

  const billSummary = await prisma.bill.aggregate({
    _sum: {
      subtotal: true,
      gstAmount: true,
      total: true,
    },
    where: {
      status: "PAID",
      createdAt: { gte: start, lt: end },
    },
  });

  res.json({
    meta: {
      year,
      month,
      page,
      pageSize,
      totalOrders,
      totalPages: Math.ceil(totalOrders / pageSize),
    },
    summary: {
      subtotal: billSummary._sum.subtotal ?? 0,
      gstAmount: billSummary._sum.gstAmount ?? 0,
      totalSales: billSummary._sum.total ?? 0,
    },
    data,
  });
});

app.get("/reports/employee-orders", async (req, res) => {
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  const role = req.query.role as string | undefined;
  const userId = req.query.userId as string | undefined;

  if (!year || !month) {
    return res.status(400).json({
      error: "year and month are required",
    });
  }

  const { start, end } = getMonthRange(year, month);

  const whereAssignments: any = {
    order: {
      createdAt: {
        gte: start,
        lt: end,
      },
    },
  };

  if (role) {
    whereAssignments.role = role;
  }

  if (userId) {
    whereAssignments.userId = userId;
  }

  const assignments = await prisma.orderAssignment.findMany({
    where: whereAssignments,
    include: {
      user: {
        select: {
          id: true,
          name: true,
          role: true,
          sequence: true,
        },
      },
      order: {
        include: {
          bills: {
            where: { status: "PAID" },
          },
        },
      },
    },
  });

  const reportMap = new Map();

  for (const a of assignments) {
    const key = a.user.id;

    const paidBill = a.order.bills[0];

    if (!reportMap.has(key)) {
      reportMap.set(key, {
        userId: a.user.id,
        name: a.user.name,
        role: a.user.role,
        sequence: a.user.sequence,
        totalOrders: 0,
        subtotal: 0,
        gstAmount: 0,
        totalSales: 0,
      });
    }

    const row = reportMap.get(key);

    row.totalOrders += 1;

    if (paidBill) {
      row.subtotal += paidBill.subtotal;
      row.gstAmount += paidBill.gstAmount;
      row.totalSales += paidBill.total;
    }
  }

  res.json({
    meta: {
      year,
      month,
      role: role ?? null,
      userId: userId ?? null,
    },
    data: Array.from(reportMap.values()),
  });
});

app.get("/reports/order-items", async (req, res) => {
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(500, Math.max(1, Number(req.query.pageSize ?? 100)));

  if (!year || !month) {
    return res.status(400).json({
      error: "year and month are required",
    });
  }

  const { start, end } = getMonthRange(year, month);
  const skip = (page - 1) * pageSize;

  const where = {
    order: {
      createdAt: { gte: start, lt: end },
    },
  };

  const [data, total] = await prisma.$transaction([
    prisma.orderItem.findMany({
      where,
      skip,
      take: pageSize,
      orderBy: {
        order: { createdAt: "desc" },
      },
      include: {
        menuItem: {
          select: { id: true, name: true },
        },
        order: {
          select: {
            id: true,
            orderType: true,
            status: true,
            tableNo: true,
            session: true,
            createdAt: true,
          },
        },
      },
    }),

    prisma.orderItem.count({ where }),
  ]);

  res.json({
    meta: {
      year,
      month,
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
    data,
  });
});

app.get("/reports/bills", async (req, res) => {
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(500, Math.max(1, Number(req.query.pageSize ?? 100)));

  if (!year || !month) {
    return res.status(400).json({
      error: "year and month are required",
    });
  }

  const { start, end } = getMonthRange(year, month);
  const skip = (page - 1) * pageSize;

  const where = {
    createdAt: { gte: start, lt: end },
  };

  const [bills, total] = await prisma.$transaction([
    prisma.bill.findMany({
      where,
      skip,
      take: pageSize,
      orderBy: { createdAt: "desc" },
      include: {
        order: {
          select: {
            id: true,
            orderType: true,
            status: true,
            tableNo: true,
            session: true,
            createdAt: true,
          },
        },
        payments: {
          select: {
            amount: true,
            mode: true,
            createdAt: true,
          },
        },
      },
    }),

    prisma.bill.count({ where }),
  ]);

  const data = bills.map(b => {
    const paidAmount = b.payments.reduce(
      (sum, p) => sum + p.amount,
      0
    );

    return {
      billId: b.id,
      billStatus: b.status,
      billTotal: b.total,
      paidAmount,
      balance: b.total - paidAmount,
      createdAt: b.createdAt,
      order: b.order,
      payments: b.payments,
    };
  });

  res.json({
    meta: {
      year,
      month,
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
    data,
  });
});

app.get("/reports/payments", async (req, res) => {
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(500, Math.max(1, Number(req.query.pageSize ?? 100)));

  if (!year || !month) {
    return res.status(400).json({
      error: "year and month are required",
    });
  }

  const { start, end } = getMonthRange(year, month);
  const skip = (page - 1) * pageSize;

  const [data, total] = await prisma.$transaction([
    prisma.payment.findMany({
      where: {
        createdAt: { gte: start, lt: end },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: pageSize,
      include: {
        bill: {
          include: {
            order: true,
          },
        },
      },
    }),

    prisma.payment.count({
      where: {
        createdAt: { gte: start, lt: end },
      },
    }),
  ]);

  res.json({
    meta: {
      year,
      month,
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
    data,
  });
});

app.get("/reports/refunds", async (req, res) => {
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(500, Math.max(1, Number(req.query.pageSize ?? 100)));

  if (!year || !month) {
    return res.status(400).json({
      error: "year and month are required",
    });
  }

  const { start, end } = getMonthRange(year, month);
  const skip = (page - 1) * pageSize;

  const where = {
    createdAt: { gte: start, lt: end },
  };

  const [refunds, total] = await prisma.$transaction([
    prisma.refund.findMany({
      where,
      skip,
      take: pageSize,
      orderBy: { createdAt: "desc" },
      include: {
        order: {
          select: {
            id: true,
            orderType: true,
            status: true,
            tableNo: true,
            session: true,
            createdAt: true,
          },
        },
        bill: {
          select: {
            id: true,
            total: true,
            status: true,
            createdAt: true,
          },
        },
      },
    }),

    prisma.refund.count({ where }),
  ]);

  const data = refunds.map(r => ({
    refundId: r.id,
    amount: r.amount,
    mode: r.mode,
    reason: r.reason,
    createdAt: r.createdAt,

    order: r.order,

    bill: r.bill
      ? {
          billId: r.bill.id,
          billTotal: r.bill.total,
          billStatus: r.bill.status,
          billCreatedAt: r.bill.createdAt,
        }
      : null,
  }));

  res.json({
    meta: {
      year,
      month,
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
    data,
  });
});

///////////////////////////////////////////////////////////////

app.listen(PORT, () => {
  console.log(`🚀 🏁 ✅ POS backend running on port ${PORT}`);
});

async function runJobsOnStartup() {
  // await runSyncOnce().catch(console.error);
  // await pollExternalOrders().catch(() => {});
  await autoSwitchSession().catch(() => {});
  await autoCancelStaleOrders().catch(() => {});
  await autoCancelStaleKitchenTickets().catch(() => {});
}

runJobsOnStartup();

// setInterval(() => {
//   runSyncOnce().catch(console.error);
// }, 15000);

// setInterval(() => {
//   pollExternalOrders().catch(() => {});
// }, 15_000);

setInterval(() => {
  autoSwitchSession().catch(() => {});
}, 15000);

setInterval(() => {
  autoCancelStaleOrders().catch(() => {});
  autoCancelStaleKitchenTickets().catch(() => {});
}, 30 * 60 * 1000);