import { Router } from "express";
import { prisma } from "../db/prisma";
import { createBillFromOrder, cancelBill } from "../services/billing.service";
import { addPayment } from "../services/payment.service";
import { printReceipt } from "../services/print.service";
import { mergeMappedParcelBeforeBilling } from "../services/mergeMappedParcel.service";

const router = Router();

// ========== CREATE BILL FROM ORDER ==========
router.post("/orders/:orderId/bill", async (req, res) => {
  const { orderId } = req.params;

  try {
    const existing = await prisma.bill.findFirst({
      where: { orderId, status: { in: ["UNPAID", "PAID"] } },
      orderBy: { createdAt: "desc" },
    });

    if (existing) return res.json(existing);

    await mergeMappedParcelBeforeBilling(orderId);
    const bill = await createBillFromOrder(orderId);
    res.json(bill);
  } catch (e: any) {
    const existing = await prisma.bill.findFirst({
      where: { orderId, status: { in: ["UNPAID", "PAID"] } },
      orderBy: { createdAt: "desc" },
    });

    if (existing) return res.json(existing);
    res.status(400).json({ error: e.message });
  }
});

// ========== ADD PAYMENT ==========
router.post("/:billId/payments", async (req, res) => {
  const { billId } = req.params;
  const { amount, mode } = req.body;

  try {
    const payment = await addPayment(billId, amount, mode);
    res.json(payment);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== PRINT BILL ==========
router.post("/:billId/print", async (req, res) => {
  const { billId } = req.params;
  res.json({ status: "PRINT_REQUESTED" });
  printReceipt({ billId }).catch(console.error);
});

// ========== CANCEL BILL ==========
router.post("/:billId/cancel", async (req, res) => {
  const { billId } = req.params;
  const { reason } = req.body;

  try {
    const b = await cancelBill(billId, reason);
    res.json(b);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

export default router;