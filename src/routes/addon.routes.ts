import { Router } from "express";
import { prisma } from "../db/prisma";
import { addAddonToBill, removeAddonFromBill, setAddonQuantity } from "../services/billAddon.service";
import { createAddonType, deleteAddonType, getAddonTypes, getAllAddonTypes, reorderAddonTypes, updateAddonType } from "../services/addonType.service";
import { recalculateBill } from "../services/recalculateBill.service";

const router = Router();

// ========== ADDON TYPES ==========
router.get("/", async (_req, res) => {
  try {
    const list = await getAddonTypes();
    res.json(list);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.get("/all", async (_req, res) => {
  try {
    const list = await getAllAddonTypes();
    res.json(list);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.post("/", async (req, res) => {
  try {
    const { name, amount } = req.body;
    const addon = await createAddonType(name, Number(amount));
    res.json(addon);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.patch("/reorder", async (req, res) => {
  try {
    await reorderAddonTypes(req.body);
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.patch("/:id", async (req, res) => {
  try {
    const addon = await updateAddonType(req.params.id, req.body);
    res.json(addon);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    await deleteAddonType(req.params.id);
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== BILL ADDONS ==========
router.post("/bills/:billId/addons", async (req, res) => {
  const { billId } = req.params;
  const { typeId } = req.body;

  try {
    const bill = await addAddonToBill(billId, typeId);
    res.json(bill);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.delete("/bills/addons/:addonId", async (req, res) => {
  const { addonId } = req.params;

  try {
    const bill = await removeAddonFromBill(addonId);
    res.json(bill);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.patch("/bills/addons/:addonId", async (req, res) => {
  const { addonId } = req.params;
  const { quantity } = req.body;

  try {
    const bill = await setAddonQuantity(addonId, quantity);
    res.json(bill);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.patch("/bills/:billId/addons", async (req, res) => {
  const { billId } = req.params;
  const { typeId, delta } = req.body;

  try {
    if (!typeId || typeof delta !== "number") {
      return res.status(400).json({ error: "typeId and delta required" });
    }

    const existing = await prisma.billAddon.findFirst({ where: { billId, typeId } });

    if (!existing && delta < 0) return res.json({ ok: true });

    if (!existing && delta > 0) {
      const type = await prisma.addonType.findUnique({ where: { id: typeId } });
      if (!type) throw new Error("Addon type not found");

      await prisma.billAddon.create({ data: { billId, typeId, quantity: 1, amount: type.amount } });
    }

    if (existing) {
      const newQty = existing.quantity + delta;
      if (newQty <= 0) {
        await prisma.billAddon.delete({ where: { id: existing.id } });
      } else {
        await prisma.billAddon.update({ where: { id: existing.id }, data: { quantity: newQty } });
      }
    }

    const updated = await recalculateBill(billId);
    res.json(updated);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

export default router;