import { Router } from "express";
import {
  getPriceTypes,
  getAllPriceTypes,
  getPriceTypeById,
  getPriceTypeByCode,
  createPriceType,
  updatePriceType,
  deletePriceType,
  reorderPriceTypes,
  togglePriceTypeActive,
} from "../services/priceType.service";
import {
  setMenuItemPrice,
  removeMenuItemPrice,
  getMenuItemPrices,
  bulkSetMenuItemPrices,
  copyPricesToMenuItem,
  getMenuItemsByPriceType,
} from "../services/menuItemPrice.service";

const router = Router();

// ========== PRICE TYPES CRUD ==========

/**
 * GET /price-types
 * Get all active price types
 */
router.get("/", async (_req, res) => {
  try {
    const types = await getPriceTypes();
    res.json(types);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

/**
 * GET /price-types/all
 * Get all price types (including inactive)
 */
router.get("/all", async (_req, res) => {
  try {
    const types = await getAllPriceTypes();
    res.json(types);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

/**
 * GET /price-types/:id
 * Get price type by ID
 */
router.get("/:id", async (req, res) => {
  try {
    const type = await getPriceTypeById(req.params.id);
    if (!type) {
      return res.status(404).json({ error: "Price type not found" });
    }
    res.json(type);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

/**
 * GET /price-types/code/:code
 * Get price type by code
 */
router.get("/code/:code", async (req, res) => {
  try {
    const type = await getPriceTypeByCode(req.params.code);
    if (!type) {
      return res.status(404).json({ error: "Price type not found" });
    }
    res.json(type);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

/**
 * POST /price-types
 * Create a new price type
 */
router.post("/", async (req, res) => {
  try {
    const { name, code, description, multiplier } = req.body;

    if (!name || !code) {
      return res.status(400).json({ error: "Name and code are required" });
    }

    const type = await createPriceType({ name, code, description, multiplier });
    res.status(201).json(type);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

/**
 * PATCH /price-types/:id
 * Update a price type
 */
router.patch("/:id", async (req, res) => {
  try {
    const type = await updatePriceType(req.params.id, req.body);
    res.json(type);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

/**
 * DELETE /price-types/:id
 * Soft delete a price type
 */
router.delete("/:id", async (req, res) => {
  try {
    await deletePriceType(req.params.id);
    res.json({ success: true, message: "Price type deleted" });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

/**
 * PATCH /price-types/:id/toggle
 * Toggle active status
 */
router.patch("/:id/toggle", async (req, res) => {
  try {
    const { isActive } = req.body;
    const type = await togglePriceTypeActive(req.params.id, !!isActive);
    res.json(type);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

/**
 * PATCH /price-types/reorder
 * Reorder price types
 */
router.patch("/reorder", async (req, res) => {
  try {
    const { order } = req.body;
    if (!Array.isArray(order)) {
      return res.status(400).json({ error: "Order array required" });
    }
    await reorderPriceTypes(order);
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== MENU ITEM PRICES ==========

/**
 * GET /price-types/menu-item/:menuItemId
 * Get all prices for a menu item
 */
router.get("/menu-item/:menuItemId", async (req, res) => {
  try {
    const prices = await getMenuItemPrices(req.params.menuItemId);
    res.json(prices);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

/**
 * POST /price-types/menu-item/:menuItemId
 * Set a price for a menu item
 */
router.post("/menu-item/:menuItemId", async (req, res) => {
  try {
    const { priceTypeId, price } = req.body;

    if (!priceTypeId || price === undefined) {
      return res.status(400).json({ error: "priceTypeId and price required" });
    }

    const result = await setMenuItemPrice({
      menuItemId: req.params.menuItemId,
      priceTypeId,
      price: Number(price),
    });

    res.json(result);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

/**
 * PUT /price-types/menu-item/:menuItemId/bulk
 * Bulk set prices for a menu item
 */
router.put("/menu-item/:menuItemId/bulk", async (req, res) => {
  try {
    const { prices } = req.body;

    if (!Array.isArray(prices)) {
      return res.status(400).json({ error: "Prices array required" });
    }

    const result = await bulkSetMenuItemPrices(req.params.menuItemId, prices);
    res.json(result);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

/**
 * DELETE /price-types/menu-item/:menuItemId/:priceTypeId
 * Remove a price from a menu item
 */
router.delete("/menu-item/:menuItemId/:priceTypeId", async (req, res) => {
  try {
    await removeMenuItemPrice(req.params.menuItemId, req.params.priceTypeId);
    res.json({ success: true, message: "Price removed" });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

/**
 * POST /price-types/menu-item/:targetItemId/copy-from/:sourceItemId
 * Copy prices from one menu item to another
 */
router.post("/menu-item/:targetItemId/copy-from/:sourceItemId", async (req, res) => {
  try {
    const result = await copyPricesToMenuItem(
      req.params.sourceItemId,
      req.params.targetItemId
    );
    res.json(result);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

/**
 * GET /price-types/by-type/:priceTypeId/items
 * Get all menu items using a specific price type
 */
router.get("/by-type/:priceTypeId/items", async (req, res) => {
  try {
    const items = await getMenuItemsByPriceType(req.params.priceTypeId);
    res.json(items);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// ========== DEFAULT PRICE TYPES SEED (Admin only) ==========

/**
 * POST /price-types/seed/defaults
 * Seed default price types
 */
router.post("/seed/defaults", async (_req, res) => {
  try {
    const defaults = [
      { name: "Regular", code: "REGULAR", description: "Standard dine-in pricing", multiplier: 1.0 },
      { name: "Parcel", code: "PARCEL", description: "Takeaway pricing", multiplier: 1.0 },
      { name: "Premium", code: "PREMIUM", description: "Premium table/service pricing", multiplier: 1.2 },
      { name: "Self Service", code: "SELF_SERVICE", description: "Self-service pricing", multiplier: 0.9 },
    ];

    const created: any[] = [];
    for (const pt of defaults) {
      try {
        const existing = await getPriceTypeByCode(pt.code);
        if (!existing) {
          const created_pt = await createPriceType(pt);
          created.push(created_pt);
        }
      } catch (e) {
        // Skip if already exists
      }
    }

    res.json({
      message: `Created ${created.length} default price types`,
      created,
    });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

export default router;