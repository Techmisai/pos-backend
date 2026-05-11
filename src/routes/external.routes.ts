import { Router } from "express";
import { createExternalOrder } from "../services/externalOrder.service";
import { getExternalMenuMappings, saveExternalMenuMapping } from "../services/externalMenuMap.service";

const router = Router();

router.post("/orders", async (req, res) => {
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

router.get("/menu-map", async (_req, res) => {
  const data = await getExternalMenuMappings();
  res.json(data);
});

router.post("/menu-map", async (req, res) => {
  const { menuItemId, platform, externalItemIds } = req.body;

  if (!menuItemId || !platform || !Array.isArray(externalItemIds)) {
    return res.status(400).json({ error: "Invalid payload" });
  }

  try {
    const result = await saveExternalMenuMapping({ menuItemId, platform, externalItemIds });
    res.json(result);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

export default router;