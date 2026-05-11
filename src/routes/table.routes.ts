import { Router } from "express";
import { prisma } from "../db/prisma";

const router = Router();

// ========== TABLES ==========
router.post("/", async (req, res) => {
  const { name, capacity, isPremium, categoryId } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: "Table name required" });
  }

  try {
    const cleanCategoryId = categoryId && typeof categoryId === "string" && categoryId.trim() !== "" ? categoryId : null;

    if (cleanCategoryId) {
      const category = await prisma.tableCategory.findUnique({ where: { id: cleanCategoryId } });
      if (!category || !category.isActive) {
        return res.status(400).json({ error: "Invalid or inactive category" });
      }
    }

    const table = await prisma.table.create({
      data: { name: name.trim(), capacity, isPremium: isPremium ?? false, categoryId: cleanCategoryId },
      include: { category: true },
    });

    return res.json(table);
  } catch (err: any) {
    if (err.code === "P2002") return res.status(409).json({ error: "Table name already exists" });
    console.error("Create table failed", err);
    return res.status(500).json({ error: "Failed to create table" });
  }
});

router.patch("/:id", async (req, res) => {
  const { id } = req.params;
  const { name, capacity, isPremium, categoryId } = req.body;

  const existing = await prisma.table.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ error: "Table not found" });

  try {
    let cleanCategoryId = undefined;

    if (categoryId !== undefined) {
      cleanCategoryId = categoryId && typeof categoryId === "string" && categoryId.trim() !== "" ? categoryId : null;
      if (cleanCategoryId !== null) {
        const category = await prisma.tableCategory.findUnique({ where: { id: cleanCategoryId } });
        if (!category || !category.isActive) return res.status(400).json({ error: "Invalid or inactive category" });
      }
    }

    const table = await prisma.table.update({
      where: { id },
      data: {
        ...(name && { name: name.trim() }),
        ...(capacity !== undefined && { capacity }),
        ...(isPremium !== undefined && { isPremium }),
        ...(cleanCategoryId !== undefined && { categoryId: cleanCategoryId }),
      },
      include: { category: true },
    });

    res.json(table);
  } catch (err: any) {
    if (err.code === "P2002") return res.status(409).json({ error: "Table name already exists" });
    console.error("Update table failed", err);
    res.status(500).json({ error: "Failed to update table" });
  }
});

router.delete("/:id", async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.table.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ error: "Table not found" });
  if (existing.status !== "FREE") return res.status(400).json({ error: "Only FREE tables can be deleted" });

  const table = await prisma.table.update({
    where: { id },
    data: { isActive: false, status: "MAINTENANCE" },
    include: { category: true },
  });

  res.json({ message: "Table deactivated (soft delete)", table });
});

router.patch("/:id/enable", async (req, res) => {
  const { id } = req.params;
  const { isActive } = req.body;

  const table = await prisma.table.update({ where: { id }, data: { isActive }, include: { category: true } });
  res.json(table);
});

router.get("/", async (_req, res) => {
  const tables = await prisma.table.findMany({ where: { isActive: true }, include: { category: true } });

  tables.sort((a, b) => {
    const na = parseInt(a.name.replace(/\D/g, ""), 10);
    const nb = parseInt(b.name.replace(/\D/g, ""), 10);
    return na - nb;
  });

  res.json(tables);
});

router.get("/all", async (_req, res) => {
  const tables = await prisma.table.findMany({ include: { category: true } });

  tables.sort((a, b) => {
    const aNum = parseInt(a.name.replace(/\D/g, ""), 10);
    const bNum = parseInt(b.name.replace(/\D/g, ""), 10);
    if (isNaN(aNum) || isNaN(bNum)) return a.name.localeCompare(b.name);
    return aNum - bNum;
  });

  res.json(tables);
});

router.patch("/:id/status", async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const allowedStatuses = ["FREE", "OCCUPIED", "BILLING", "MAINTENANCE"];
  if (!allowedStatuses.includes(status)) return res.status(400).json({ error: "Invalid status" });

  const table = await prisma.table.findUnique({ where: { id } });
  if (!table) return res.status(404).json({ error: "Table not found" });
  if (!table.isActive) return res.status(400).json({ error: "Inactive table cannot change status" });
  if (status === "MAINTENANCE" && table.status !== "FREE") return res.status(400).json({ error: "Only FREE tables can be put into maintenance" });
  if (status === "FREE" && table.status === "BILLING") return res.status(400).json({ error: "Complete billing before freeing table" });

  const updatedTable = await prisma.table.update({ where: { id }, data: { status }, include: { category: true } });
  res.json(updatedTable);
});

// ========== TABLE CATEGORIES ==========
router.post("/categories", async (req, res) => {
  const { name } = req.body;

  if (!name || !name.trim()) return res.status(400).json({ error: "Category name required" });

  try {
    const category = await prisma.tableCategory.create({ data: { name: name.trim() } });
    res.json(category);
  } catch (err: any) {
    if (err.code === "P2002") return res.status(409).json({ error: "Category already exists" });
    console.error("Create table category failed", err);
    res.status(500).json({ error: "Failed to create category" });
  }
});

router.get("/categories", async (_req, res) => {
  const categories = await prisma.tableCategory.findMany({ where: { isActive: true }, orderBy: { name: "asc" } });
  res.json(categories);
});

router.delete("/categories/:id", async (req, res) => {
  const { id } = req.params;
  const category = await prisma.tableCategory.update({ where: { id }, data: { isActive: false } });
  res.json(category);
});

router.patch("/categories/:id", async (req, res) => {
  const { id } = req.params;
  const { name, isActive } = req.body;

  const existing = await prisma.tableCategory.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ error: "Category not found" });

  if (isActive === false) {
    const tablesUsing = await prisma.table.count({ where: { categoryId: id, isActive: true } });
    if (tablesUsing > 0) return res.status(400).json({ error: "Cannot disable category. Tables are still assigned." });
  }

  try {
    const updated = await prisma.tableCategory.update({
      where: { id },
      data: { ...(name && { name: name.trim() }), ...(isActive !== undefined && { isActive }) },
    });
    res.json(updated);
  } catch (err: any) {
    if (err.code === "P2002") return res.status(409).json({ error: "Category name already exists" });
    res.status(500).json({ error: "Failed to update category" });
  }
});

export default router;