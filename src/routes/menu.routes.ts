import { Router } from "express";
import { prisma } from "../db/prisma";
import { autoSwitchSession } from "../services/session.service";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";
import { pushOutbox } from "../sync/outbox";
import { bulkSetMenuItemPrices } from "../services/menuItemPrice.service";

const router = Router();

// ========== CATEGORIES ==========
router.post("/categories", async (req, res) => {
  try {
    const { name } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ error: "Name required" });

    const existing = await prisma.category.findUnique({ where: { name: name.trim() } });
    if (existing) return res.status(400).json({ error: "Category already exists" });

    const category = await prisma.category.create({ data: { name: name.trim() } });
    res.json(category);
  } catch {
    res.status(500).json({ error: "Failed to create category" });
  }
});

router.get("/categories", async (_req, res) => {
  try {
    const categories = await prisma.category.findMany({ where: { isActive: true }, orderBy: { name: "asc" } });
    res.json(categories);
  } catch {
    res.status(500).json({ error: "Failed to fetch categories" });
  }
});

router.put("/categories/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { name, isActive } = req.body;

    const updated = await prisma.category.update({
      where: { id },
      data: { ...(name !== undefined && { name: name.trim() }), ...(isActive !== undefined && { isActive }) },
    });
    res.json(updated);
  } catch {
    res.status(500).json({ error: "Failed to update category" });
  }
});

router.delete("/categories/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const usageCount = await prisma.menuItem.count({ where: { categoryId: id, isActive: true } });
    if (usageCount > 0) return res.status(400).json({ error: "Cannot delete category. It is used by menu items." });

    await prisma.category.update({ where: { id }, data: { isActive: false } });
    res.json({ success: true });
  } catch {
    res.status(500).json({ error: "Failed to delete category" });
  }
});

// ========== MENU ITEMS ==========

/**
 * POST /menu/items
 * Create a new menu item with optional price type mappings
 */
router.post("/items", async (req, res) => {
  const {
    name,
    price,
    session,
    categoryId,
    isEnabled = true,
    prices, // NEW: array of { priceTypeId, price }
  } = req.body;

  if (!name || price <= 0 || !session || !categoryId) {
    return res.status(400).json({ error: "Invalid input - name, price, session, categoryId required" });
  }

  const category = await prisma.category.findUnique({ where: { id: categoryId } });
  if (!category || !category.isActive) return res.status(400).json({ error: "Invalid category" });

  const lastItem = await prisma.menuItem.findFirst({ orderBy: { serialNo: "desc" }, select: { serialNo: true } });
  const nextSerialNo = lastItem ? lastItem.serialNo + 1 : 1;

  // Create menu item with ONLY base price
  const item = await prisma.menuItem.create({
    data: {
      serialNo: nextSerialNo,
      name: name.trim(),
      price: Number(price),
      session,
      isEnabled,
      categoryId,
    },
    include: { category: true },
  });

  // Create price type mappings if provided
  if (prices && Array.isArray(prices) && prices.length > 0) {
    await bulkSetMenuItemPrices(item.id, prices);
  }

  await prisma.auditLog.create({
    data: {
      action: "CREATE_MENU_ITEM",
      entityId: item.id,
      reason: `Menu item created: ${item.name} (#${item.serialNo})`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({ entityType: "MENU_ITEM", entityId: item.id, action: "CREATE", payload: item });

  // Return item with its prices
  const itemWithPrices = await prisma.menuItem.findUnique({
    where: { id: item.id },
    include: { category: true, prices: { include: { priceType: true } } },
  });

  res.json(itemWithPrices);
});

/**
 * PATCH /menu/items/:id
 * Update menu item (base price only - price types updated separately)
 */
router.patch("/items/:id", async (req, res) => {
  const { id } = req.params;
  const { name, price, session, categoryId, isEnabled } = req.body;

  const existing = await prisma.menuItem.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ error: "Menu item not found" });

  if (categoryId !== undefined) {
    const category = await prisma.category.findUnique({ where: { id: categoryId } });
    if (!category || !category.isActive) return res.status(400).json({ error: "Invalid category" });
  }

  // Update only base fields - price types are managed separately
  const item = await prisma.menuItem.update({
    where: { id },
    data: {
      ...(name !== undefined && { name: name.trim() }),
      ...(price !== undefined && { price: Number(price) }),
      ...(session !== undefined && { session }),
      ...(categoryId !== undefined && { categoryId }),
      ...(isEnabled !== undefined && { isEnabled }),
    },
    include: { category: true, prices: { include: { priceType: true } } },
  });

  await prisma.auditLog.create({
    data: {
      action: "UPDATE_MENU_ITEM",
      entityId: item.id,
      reason: `Menu item updated: ${item.name}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({ entityType: "MENU_ITEM", entityId: item.id, action: "UPDATE", payload: item });

  res.json(item);
});

/**
 * PATCH /menu/items/:id/enable
 * Enable/disable menu item
 */
router.patch("/items/:id/enable", async (req, res) => {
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

  await pushOutbox({ entityType: "MENU_ITEM", entityId: item.id, action: isEnabled ? "ENABLE" : "DISABLE", payload: item });

  res.json(item);
});

/**
 * PATCH /menu/items/:id/sessionOverride
 * Toggle session override
 */
router.patch("/items/:id/sessionOverride", async (req, res) => {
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

  await pushOutbox({ entityType: "MENU_ITEM", entityId: item.id, action: "UPDATE_SESSION_OVERRIDE", payload: item });

  res.json(item);
});

/**
 * GET /menu/items
 * Get active menu items for current session
 */
router.get("/items", async (_req, res) => {
  await autoSwitchSession().catch(() => {});

  const activeSession = await prisma.session.findFirst({ where: { isActive: true } });
  const where: any = { isEnabled: true, isActive: true };

  if (activeSession) where.OR = [{ session: activeSession.name }, { sessionOverride: true }];

  const items = await prisma.menuItem.findMany({
    where,
    orderBy: { name: "asc" },
    include: { category: true, prices: { include: { priceType: true } } },
  });

  res.json(items);
});

/**
 * GET /menu/items/all
 * Get all menu items (including inactive)
 */
router.get("/items/all", async (_req, res) => {
  const items = await prisma.menuItem.findMany({
    where: { isActive: true },
    orderBy: { serialNo: "asc" },
    include: { category: true, prices: { include: { priceType: true } } },
  });

  res.json(items);
});

/**
 * GET /menu/items/:id
 * Get single menu item with prices
 */
router.get("/items/:id", async (req, res) => {
  const { id } = req.params;

  const item = await prisma.menuItem.findUnique({
    where: { id },
    include: { category: true, prices: { include: { priceType: true } } },
  });

  if (!item) return res.status(404).json({ error: "Menu item not found" });

  res.json(item);
});

/**
 * DELETE /menu/items/:id
 * Soft delete menu item
 */
router.delete("/items/:id", async (req, res) => {
  const { id } = req.params;

  const item = await prisma.menuItem.update({
    where: { id },
    data: { isActive: false, isEnabled: false },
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

  await pushOutbox({ entityType: "MENU_ITEM", entityId: item.id, action: "DELETE", payload: item });

  res.json({ message: "Menu item disabled (soft deleted)", item });
});

export default router;