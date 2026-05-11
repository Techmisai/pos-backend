import { prisma } from "../db/prisma";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";
import { pushOutbox } from "../sync/outbox";

export type SetMenuItemPriceInput = {
  menuItemId: string;
  priceTypeId: string;
  price: number;
};

export type BulkSetMenuItemPriceInput = {
  priceTypeId: string;
  price: number;
};

// ========== SET SINGLE PRICE ==========

export async function setMenuItemPrice(input: SetMenuItemPriceInput) {
  const { menuItemId, priceTypeId, price } = input;

  if (price < 0) throw new Error("Invalid price");

  const menuItem = await prisma.menuItem.findUnique({
    where: { id: menuItemId, isActive: true },
  });
  if (!menuItem) throw new Error("Menu item not found");

  const priceType = await prisma.priceType.findFirst({
    where: { id: priceTypeId, isDeleted: false, isActive: true },
  });
  if (!priceType) throw new Error("Price type not found or inactive");

  const existing = await prisma.menuItemPrice.findUnique({
    where: {
      menuItemId_priceTypeId: { menuItemId, priceTypeId },
    },
  });

  let result;
  let action;

  if (existing) {
    result = await prisma.menuItemPrice.update({
      where: { id: existing.id },
      data: { price },
      include: { priceType: true },
    });
    action = "UPDATE";
  } else {
    result = await prisma.menuItemPrice.create({
      data: { menuItemId, priceTypeId, price },
      include: { priceType: true },
    });
    action = "CREATE";
  }

  await prisma.auditLog.create({
    data: {
      action: "SET_MENU_ITEM_PRICE",
      entityId: menuItemId,
      reason: `Set ${priceType.name} price to ₹${price} for ${menuItem.name}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "MENU_ITEM_PRICE",
    entityId: result.id,
    action,
    payload: result,
  });

  return result;
}

// ========== REMOVE PRICE ==========

export async function removeMenuItemPrice(menuItemId: string, priceTypeId: string) {
  const existing = await prisma.menuItemPrice.findUnique({
    where: {
      menuItemId_priceTypeId: { menuItemId, priceTypeId },
    },
    include: {
      menuItem: { select: { name: true } },
      priceType: { select: { name: true } },
    },
  });

  if (!existing) throw new Error("Price not found for this menu item");

  const result = await prisma.menuItemPrice.delete({
    where: { id: existing.id },
  });

  await prisma.auditLog.create({
    data: {
      action: "REMOVE_MENU_ITEM_PRICE",
      entityId: menuItemId,
      reason: `Removed ${existing.priceType.name} price from ${existing.menuItem.name}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "MENU_ITEM_PRICE",
    entityId: result.id,
    action: "DELETE",
    payload: result,
  });

  return result;
}

// ========== GET ALL PRICES FOR MENU ITEM ==========

export async function getMenuItemPrices(menuItemId: string) {
  return prisma.menuItemPrice.findMany({
    where: { menuItemId },
    include: {
      priceType: {
        select: {
          id: true,
          name: true,
          code: true,
          multiplier: true,
          isActive: true,
        },
      },
    },
    orderBy: { priceType: { sortOrder: "asc" } },
  });
}

// ========== GET SPECIFIC PRICE BY CODE ==========

export async function getMenuItemPriceByCode(menuItemId: string, priceTypeCode: string) {
  return prisma.menuItemPrice.findFirst({
    where: {
      menuItemId,
      priceType: {
        code: priceTypeCode,
        isActive: true,
        isDeleted: false,
      },
    },
    include: { priceType: true },
  });
}

// ========== BULK SET PRICES ==========

export async function bulkSetMenuItemPrices(
  menuItemId: string,
  prices: BulkSetMenuItemPriceInput[]
) {
  if (!Array.isArray(prices)) throw new Error("Invalid prices array");

  const menuItem = await prisma.menuItem.findUnique({
    where: { id: menuItemId, isActive: true },
  });
  if (!menuItem) throw new Error("Menu item not found");

  // Validate all price types exist and are active
  const priceTypeIds = prices.map((p) => p.priceTypeId);
  const validPriceTypes = await prisma.priceType.findMany({
    where: {
      id: { in: priceTypeIds },
      isDeleted: false,
      isActive: true,
    },
    select: { id: true, name: true },
  });

  if (validPriceTypes.length !== prices.length) {
    throw new Error("One or more price types are invalid or inactive");
  }

  const results = await prisma.$transaction(async (tx) => {
    const created: any[] = [];

    for (const p of prices) {
      if (p.price < 0) throw new Error(`Invalid price for price type ${p.priceTypeId}`);

      const existing = await tx.menuItemPrice.findUnique({
        where: {
          menuItemId_priceTypeId: { menuItemId, priceTypeId: p.priceTypeId },
        },
      });

      let result;
      if (existing) {
        result = await tx.menuItemPrice.update({
          where: { id: existing.id },
          data: { price: p.price },
          include: { priceType: true },
        });
      } else {
        result = await tx.menuItemPrice.create({
          data: { menuItemId, priceTypeId: p.priceTypeId, price: p.price },
          include: { priceType: true },
        });
      }
      created.push(result);
    }

    return created;
  });

  const priceTypeNames = validPriceTypes.map((pt) => pt.name).join(", ");

  await prisma.auditLog.create({
    data: {
      action: "BULK_SET_MENU_ITEM_PRICES",
      entityId: menuItemId,
      reason: `Bulk set prices (${priceTypeNames}) for ${menuItem.name}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  for (const result of results) {
    await pushOutbox({
      entityType: "MENU_ITEM_PRICE",
      entityId: result.id,
      action: "UPDATE",
      payload: result,
    });
  }

  return results;
}

// ========== GET MENU ITEMS BY PRICE TYPE ==========

export async function getMenuItemsByPriceType(priceTypeId: string) {
  return prisma.menuItemPrice.findMany({
    where: {
      priceTypeId,
      menuItem: { isActive: true },
    },
    include: {
      menuItem: {
        include: {
          category: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: { menuItem: { name: "asc" } },
  });
}

// ========== COPY PRICES FROM ONE ITEM TO ANOTHER ==========

export async function copyPricesToMenuItem(sourceMenuItemId: string, targetMenuItemId: string) {
  const targetItem = await prisma.menuItem.findUnique({
    where: { id: targetMenuItemId, isActive: true },
  });
  if (!targetItem) throw new Error("Target menu item not found");

  const sourcePrices = await getMenuItemPrices(sourceMenuItemId);

  if (sourcePrices.length === 0) {
    return { copied: 0, message: "No prices to copy" };
  }

  const prices = sourcePrices.map((p) => ({
    priceTypeId: p.priceTypeId,
    price: p.price,
  }));

  const results = await bulkSetMenuItemPrices(targetMenuItemId, prices);

  await prisma.auditLog.create({
    data: {
      action: "COPY_MENU_ITEM_PRICES",
      entityId: targetMenuItemId,
      reason: `Copied ${sourcePrices.length} prices from ${sourceMenuItemId} to ${targetMenuItemId}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  return {
    copied: results.length,
    prices: results,
  };
}

// ========== GET PRICE FOR ORDER (Helper function) ==========

export async function getApplicablePrice(
  menuItemId: string,
  orderMode?: string | null,
  priceTypeId?: string | null
) {
  const menuItem = await prisma.menuItem.findUnique({
    where: { id: menuItemId },
    select: { price: true, name: true },
  });

  if (!menuItem) throw new Error("Menu item not found");

  let finalPrice = menuItem.price;
  let usedPriceTypeCode: string | null = null;
  let usedPriceTypeId: string | null = null;

  // Try to find by priceTypeId first
  if (priceTypeId) {
    const menuItemPrice = await prisma.menuItemPrice.findUnique({
      where: {
        menuItemId_priceTypeId: { menuItemId, priceTypeId },
      },
      include: { priceType: true },
    });

    if (menuItemPrice && menuItemPrice.priceType.isActive && !menuItemPrice.priceType.isDeleted) {
      finalPrice = menuItemPrice.price;
      usedPriceTypeCode = menuItemPrice.priceType.code;
      usedPriceTypeId = menuItemPrice.priceType.id;
    }
  }

  // Fallback to orderMode if no priceTypeId match
  if (!usedPriceTypeId && orderMode && orderMode !== "REGULAR") {
    const menuItemPrice = await prisma.menuItemPrice.findFirst({
      where: {
        menuItemId,
        priceType: {
          code: orderMode,
          isActive: true,
          isDeleted: false,
        },
      },
      include: { priceType: true },
    });

    if (menuItemPrice) {
      finalPrice = menuItemPrice.price;
      usedPriceTypeCode = menuItemPrice.priceType.code;
      usedPriceTypeId = menuItemPrice.priceType.id;
    }
  }

  return {
    price: finalPrice,
    priceSource: usedPriceTypeCode ?? "NORMAL",
    priceTypeId: usedPriceTypeId,
    isCustomPrice: usedPriceTypeId !== null,
  };
}

// ========== VALIDATE PRICE TYPE EXISTS ==========

export async function validatePriceType(priceTypeId: string) {
  const priceType = await prisma.priceType.findFirst({
    where: {
      id: priceTypeId,
      isDeleted: false,
      isActive: true,
    },
  });

  return priceType !== null;
}