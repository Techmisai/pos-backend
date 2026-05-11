import { Router } from "express";
import { prisma } from "../db/prisma";
import { refundOrder, getOrderHistoryForRefunds } from "../services/refund.service";

const router = Router();

router.post("/orders/:orderId/refund", async (req, res) => {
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
    res.status(400).json({ error: e.message ?? "Refund failed" });
  }
});

router.get("/orders/:orderId/refunds", async (req, res) => {
  try {
    const refunds = await prisma.refund.findMany({ where: { orderId: req.params.orderId }, orderBy: { createdAt: "asc" } });
    res.json(refunds);
  } catch (e: any) {
    res.status(400).json({ error: e.message ?? "Failed to fetch refunds" });
  }
});

router.get("/history", async (req, res) => {
  try {
    const days = req.query.days && Number(req.query.days) > 0 ? Number(req.query.days) : 30;
    const page = req.query.page && Number(req.query.page) > 0 ? Number(req.query.page) : 1;
    const limit = req.query.limit && Number(req.query.limit) > 0 ? Number(req.query.limit) : 20;

    const result = await getOrderHistoryForRefunds({ days, page, limit });
    res.json(result);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

export default router;