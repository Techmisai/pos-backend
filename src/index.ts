import express from "express";
import cors from "cors";
import swaggerUi from "swagger-ui-express";

import { prisma } from "./db/prisma";
import { swaggerSpec } from "./swagger";
import { runAllSeeds } from "../prisma/seed/seed";
import { getDeviceConfig, updateDeviceConfig } from "./config/deviceConfig";
import { requireRegisteredPOS } from "./guards/posRegistration.guard";
import { attachUser } from "./middlewares/userContext.middleware";
import { requireUser } from "./guards/requireUser";
import { posLockGuard } from "./middlewares/posLock.middleware";

import { autoSwitchSession } from "./services/session.service";
import { autoCancelStaleOrders, autoCancelStaleKitchenTickets } from "./jobs/autoCleanup.job";

import routes from "./routes";

const app = express();
const PORT = 3000;

// ========== GLOBAL MIDDLEWARE ==========
app.use(cors());
app.use(express.json());
app.use("/swagger", swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// ========== BOOTSTRAP ==========
async function bootstrap() {
  const config = getDeviceConfig();
  if (!config.isSeeded) {
    await runAllSeeds();
    updateDeviceConfig({ isSeeded: true });
  }
}
bootstrap();

// ========== PUBLIC ROUTES (No Auth Required) ==========
app.get("/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "OK", db: "CONNECTED" });
  } catch (err) {
    res.status(500).json({ status: "ERROR", db: "NOT_CONNECTED" });
  }
});

app.get("/version", (_req, res) => {
  res.json({ version: "1.0.0" });
});

// ========== POS REGISTRATION GUARD ==========
app.use(requireRegisteredPOS);

// ========== SYNC ROUTES (API Key Auth) ==========
app.get("/sync/health", async (_req, res) => {
  const pending = await prisma.syncOutbox.count({ where: { status: "PENDING" } });
  const failed = await prisma.syncOutbox.count({ where: { status: "FAILED" } });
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

// ========== RECEIPT ROUTES (Public but require registered POS) ==========
app.get("/billing/:billId/receipt", async (req, res) => {
  const { generateBillingReceipt } = await import("./services/receipts/billing.receipt");
  await generateBillingReceipt(req.params.billId, res);
});

app.get("/order/:orderId/receipt", async (req, res) => {
  const { generateOrderReceipt } = await import("./services/receipts/order.receipt");
  const isPreview = String(req.query.isPreview ?? "false").toLowerCase() === "true";
  await generateOrderReceipt(req.params.orderId, res, { isPreview });
});

// ========== AUTH GUARDS (Apply to all routes below) ==========
app.use(attachUser);
app.use(requireUser());
app.use(posLockGuard);

// ========== PROTECTED ROUTES ==========
app.use("/", routes);

// ========== START SERVER ==========
app.listen(PORT, () => {
  console.log(`🚀 POS backend running on port ${PORT}`);
});

// ========== BACKGROUND JOBS ==========
async function runJobsOnStartup() {
  await autoSwitchSession().catch(() => {});
  await autoCancelStaleOrders().catch(() => {});
  await autoCancelStaleKitchenTickets().catch(() => {});
}
runJobsOnStartup();

setInterval(() => autoSwitchSession().catch(() => {}), 15000);
setInterval(() => {
  autoCancelStaleOrders().catch(() => {});
  autoCancelStaleKitchenTickets().catch(() => {});
}, 30 * 60 * 1000);