import { prisma } from "../db/prisma";

export async function getAddonTypes() {
  return prisma.addonType.findMany({
    where: { isActive: true, isDeleted: false },
    orderBy: [
      { sortOrder: "asc" },
      { createdAt: "asc" },
    ],
  });
}

export async function getAllAddonTypes() {
  return prisma.addonType.findMany({
    where: { isDeleted: false },
    orderBy: [
      { isActive: "desc" },
      { sortOrder: "asc" },
      { createdAt: "asc" },
    ],
  });
}

export async function createAddonType(name: string, amount: number) {
  if (!name || !name.trim()) {
    throw new Error("Addon name required");
  }

  if (typeof amount !== "number" || amount < 0) {
    throw new Error("Invalid amount");
  }

  const trimmed = name.trim();

  const existing = await prisma.addonType.findFirst({
    where: {
      name: trimmed,
      isDeleted: false,
    },
  });

  if (existing) {
    throw new Error("Addon already exists");
  }

  const last = await prisma.addonType.findFirst({
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });

  const nextSort = (last?.sortOrder ?? 0) + 1;

  return prisma.addonType.create({
    data: {
      name: trimmed,
      amount,
      sortOrder: nextSort,
    },
  });
}

export async function updateAddonType(
  id: string,
  data: {
    name?: string;
    amount?: number;
    isActive?: boolean;
    sortOrder?: number;
  }
) {
  const existing = await prisma.addonType.findUnique({
    where: { id },
  });

  if (!existing) throw new Error("Addon not found");

  if (data.name !== undefined) {
    if (!data.name.trim()) throw new Error("Invalid name");

    const duplicate = await prisma.addonType.findFirst({
      where: {
        name: data.name.trim(),
        isDeleted: false,
        NOT: { id },
      },
    });

    if (duplicate) throw new Error("Addon name already exists");

    data.name = data.name.trim();
  }

  if (data.amount !== undefined && data.amount < 0) {
    throw new Error("Invalid amount");
  }

  return prisma.addonType.update({
    where: { id },
    data,
  });
}

export async function deleteAddonType(id: string) {
  const existing = await prisma.addonType.findUnique({
    where: { id },
  });

  if (!existing) throw new Error("Addon not found");

  return prisma.addonType.update({
    where: { id },
    data: {
      isDeleted: true,
      isActive: false,
    },
  });
}

export async function toggleAddonType(id: string, isActive: boolean) {
  return prisma.addonType.update({
    where: { id },
    data: { isActive },
  });
}

export async function reorderAddonTypes(order: { id: string; sortOrder: number }[]) {
  if (!Array.isArray(order) || order.length === 0) return;

  await prisma.$transaction(
    order.map((o) =>
      prisma.addonType.updateMany({
        where: {
          id: o.id,
          isDeleted: false,
        },
        data: { sortOrder: o.sortOrder },
      })
    )
  );
}
