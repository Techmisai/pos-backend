import { prisma } from "../db/prisma";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";
import { pushOutbox } from "../sync/outbox";

export type CreatePriceTypeInput = {
  name: string;
  code: string;
  description?: string;
  multiplier?: number;
};

export type UpdatePriceTypeInput = {
  name?: string;
  description?: string;
  multiplier?: number;
  isActive?: boolean;
  sortOrder?: number;
};

// ========== READ OPERATIONS ==========

export async function getPriceTypes(includeInactive = false) {
  return prisma.priceType.findMany({
    where: {
      isDeleted: false,
      ...(includeInactive ? {} : { isActive: true }),
    },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

export async function getAllPriceTypes() {
  return prisma.priceType.findMany({
    where: { isDeleted: false },
    orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

export async function getPriceTypeById(id: string) {
  return prisma.priceType.findFirst({
    where: { id, isDeleted: false },
  });
}

export async function getPriceTypeByCode(code: string) {
  return prisma.priceType.findFirst({
    where: { code, isDeleted: false },
  });
}

// ========== CREATE OPERATION ==========

export async function createPriceType(input: CreatePriceTypeInput) {
  const { name, code, description, multiplier = 1.0 } = input;

  if (!name?.trim()) throw new Error("Name required");
  if (!code?.trim()) throw new Error("Code required");
  if (multiplier < 0) throw new Error("Invalid multiplier");

  const existing = await prisma.priceType.findFirst({
    where: {
      OR: [
        { name: name.trim() },
        { code: code.trim().toUpperCase() },
      ],
      isDeleted: false,
    },
  });

  if (existing) {
    throw new Error("Price type with this name or code already exists");
  }

  const last = await prisma.priceType.findFirst({
    where: { isDeleted: false },
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });

  const priceType = await prisma.priceType.create({
    data: {
      name: name.trim(),
      code: code.trim().toUpperCase(),
      description: description?.trim(),
      multiplier,
      sortOrder: (last?.sortOrder ?? 0) + 1,
    },
  });

  await prisma.auditLog.create({
    data: {
      action: "CREATE_PRICE_TYPE",
      entityId: priceType.id,
      reason: `Price type created: ${priceType.name} (${priceType.code})`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "PRICE_TYPE",
    entityId: priceType.id,
    action: "CREATE",
    payload: priceType,
  });

  return priceType;
}

// ========== UPDATE OPERATION ==========

export async function updatePriceType(id: string, input: UpdatePriceTypeInput) {
  const existing = await prisma.priceType.findFirst({
    where: { id, isDeleted: false },
  });

  if (!existing) throw new Error("Price type not found");

  if (input.name !== undefined) {
    if (!input.name.trim()) throw new Error("Invalid name");
    const duplicate = await prisma.priceType.findFirst({
      where: {
        name: input.name.trim(),
        isDeleted: false,
        NOT: { id },
      },
    });
    if (duplicate) throw new Error("Price type name already exists");
  }

  const updated = await prisma.priceType.update({
    where: { id },
    data: {
      ...(input.name !== undefined && { name: input.name.trim() }),
      ...(input.description !== undefined && { description: input.description?.trim() }),
      ...(input.multiplier !== undefined && { multiplier: input.multiplier }),
      ...(input.isActive !== undefined && { isActive: input.isActive }),
      ...(input.sortOrder !== undefined && { sortOrder: input.sortOrder }),
    },
  });

  await prisma.auditLog.create({
    data: {
      action: "UPDATE_PRICE_TYPE",
      entityId: updated.id,
      reason: `Price type updated: ${updated.name}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "PRICE_TYPE",
    entityId: updated.id,
    action: "UPDATE",
    payload: updated,
  });

  return updated;
}

// ========== DELETE OPERATION (SOFT DELETE) ==========

export async function deletePriceType(id: string) {
  const existing = await prisma.priceType.findFirst({
    where: { id, isDeleted: false },
  });

  if (!existing) throw new Error("Price type not found");

  // Check if in use
  const usageCount = await prisma.menuItemPrice.count({
    where: { priceTypeId: id },
  });

  if (usageCount > 0) {
    throw new Error("Cannot delete price type that is in use by menu items");
  }

  const orderUsageCount = await prisma.order.count({
    where: { priceTypeId: id },
  });

  if (orderUsageCount > 0) {
    throw new Error("Cannot delete price type that is used in orders");
  }

  const deleted = await prisma.priceType.update({
    where: { id },
    data: {
      isDeleted: true,
      isActive: false,
    },
  });

  await prisma.auditLog.create({
    data: {
      action: "DELETE_PRICE_TYPE",
      entityId: deleted.id,
      reason: `Price type deleted: ${deleted.name}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "PRICE_TYPE",
    entityId: deleted.id,
    action: "DELETE",
    payload: deleted,
  });

  return deleted;
}

// ========== REORDER OPERATION ==========

export async function reorderPriceTypes(order: { id: string; sortOrder: number }[]) {
  if (!Array.isArray(order) || order.length === 0) return;

  await prisma.$transaction(
    order.map((o) =>
      prisma.priceType.updateMany({
        where: { id: o.id, isDeleted: false },
        data: { sortOrder: o.sortOrder },
      })
    )
  );
}

// ========== TOGGLE ACTIVE ==========

export async function togglePriceTypeActive(id: string, isActive: boolean) {
  const existing = await prisma.priceType.findFirst({
    where: { id, isDeleted: false },
  });

  if (!existing) throw new Error("Price type not found");

  const updated = await prisma.priceType.update({
    where: { id },
    data: { isActive },
  });

  await prisma.auditLog.create({
    data: {
      action: isActive ? "ENABLE_PRICE_TYPE" : "DISABLE_PRICE_TYPE",
      entityId: updated.id,
      reason: `${isActive ? "Enabled" : "Disabled"} price type: ${updated.name}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  return updated;
}