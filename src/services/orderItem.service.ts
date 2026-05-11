import { prisma } from "../db/prisma";
import { ORDER_STATUS } from "../constants";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";

type AddItemInput = {
  orderId: string;
  menuItemId: string;
  qty: number;
  price?: number;              // Optional now - will be auto-calculated if not provided
  isParcelOrigin?: boolean;
  priceSource?: string;        // Now dynamic - can be any price type code
  priceTypeId?: string;        // NEW: specific price type ID
};

// ========== ADD ITEM TO ORDER (UPDATED) ==========
export async function addItemToOrder(input: AddItemInput) {
  const order = await prisma.order.findUnique({
    where: { id: input.orderId },
    include: { priceType: true },
  });

  if (!order) {
    throw new Error("Order not found");
  }

  if (
    order.status === ORDER_STATUS.BILLING ||
    order.status === ORDER_STATUS.COMPLETED ||
    order.status === ORDER_STATUS.CANCELLED ||
    order.status === ORDER_STATUS.MERGED
  ) {
    throw new Error("Cannot add items to completed/cancelled order");
  }

  if (input.qty <= 0) {
    throw new Error("Invalid quantity");
  }

  // ========== GET MENU ITEM ==========
  const menuItem = await prisma.menuItem.findUnique({
    where: { id: input.menuItemId },
  });

  if (!menuItem) {
    throw new Error("Menu item not found");
  }

  if (!menuItem.isEnabled) {
    throw new Error("Menu item is disabled");
  }

  // ========== DETERMINE PRICE ==========
  let finalPrice: number;
  let priceSource = "NORMAL";
  let priceTypeId: string | null = null;

  if (input.price !== undefined) {
    // Manual price override (for custom items or manager override)
    if (input.price < 0) throw new Error("Invalid price");
    finalPrice = input.price;
    priceSource = input.priceSource ?? "MANUAL";
  } else {
    // Auto-calculate price based on order mode/price type
    const priceInfo = await getApplicablePrice(
      menuItem.id,
      menuItem.price,
      order.orderMode,
      order.priceTypeId,
      input.priceTypeId
    );
    
    finalPrice = priceInfo.price;
    priceSource = priceInfo.priceSource;
    priceTypeId = priceInfo.priceTypeId;
  }

  // ========== CREATE ORDER ITEM ==========
  const item = await prisma.orderItem.create({
    data: {
      orderId: input.orderId,
      menuItemId: input.menuItemId,
      customName: "",
      qty: input.qty,
      price: finalPrice,
      isParcelOrigin: Boolean(input.isParcelOrigin),
      priceSource: priceSource as any, // Cast to enum
      priceTypeId: priceTypeId,
    },
    include: {
      menuItem: { select: { name: true } },
    },
  });

  // ========== AUDIT LOG ==========
  await prisma.auditLog.create({
    data: {
      action: "CREATE_ORDER_ITEM",
      entityId: item.id,
      reason: `Order item added | orderId=${order.id} | item=${menuItem.name} | qty=${input.qty} | price=${finalPrice} | source=${priceSource}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  return item;
}

// ========== HELPER: Get Applicable Price ==========
async function getApplicablePrice(
  menuItemId: string,
  defaultPrice: number,
  orderMode?: string | null,
  orderPriceTypeId?: string | null,
  itemPriceTypeId?: string | null
): Promise<{ price: number; priceSource: string; priceTypeId: string | null }> {
  
  const priceTypeIdToUse = itemPriceTypeId || orderPriceTypeId;
  const modeToUse = orderMode;

  // Try by specific priceTypeId first
  if (priceTypeIdToUse) {
    const menuItemPrice = await prisma.menuItemPrice.findUnique({
      where: {
        menuItemId_priceTypeId: {
          menuItemId,
          priceTypeId: priceTypeIdToUse,
        },
      },
      include: { priceType: true },
    });

    if (menuItemPrice && menuItemPrice.priceType.isActive && !menuItemPrice.priceType.isDeleted) {
      return {
        price: menuItemPrice.price,
        priceSource: menuItemPrice.priceType.code,
        priceTypeId: menuItemPrice.priceType.id,
      };
    }
  }

  // Try by orderMode code
  if (modeToUse && modeToUse !== "REGULAR") {
    const menuItemPrice = await prisma.menuItemPrice.findFirst({
      where: {
        menuItemId,
        priceType: {
          code: modeToUse,
          isActive: true,
          isDeleted: false,
        },
      },
      include: { priceType: true },
    });

    if (menuItemPrice) {
      return {
        price: menuItemPrice.price,
        priceSource: menuItemPrice.priceType.code,
        priceTypeId: menuItemPrice.priceType.id,
      };
    }
  }

  // Fallback to default price
  return {
    price: defaultPrice,
    priceSource: "NORMAL",
    priceTypeId: null,
  };
}

// ========== ADD CUSTOM ITEM TO ORDER ==========
type AddCustomItemInput = {
  orderId: string;
  name: string;
  qty: number;
  price: number;
  isParcelOrigin?: boolean;
};

export async function addCustomItemToOrder(input: AddCustomItemInput) {
  const order = await prisma.order.findUnique({
    where: { id: input.orderId },
  });

  if (!order) {
    throw new Error("Order not found");
  }

  if (
    order.status === ORDER_STATUS.BILLING ||
    order.status === ORDER_STATUS.COMPLETED ||
    order.status === ORDER_STATUS.CANCELLED ||
    order.status === ORDER_STATUS.MERGED
  ) {
    throw new Error("Cannot add items to completed/cancelled order");
  }

  if (!input.name?.trim()) throw new Error("Item name required");
  if (input.qty <= 0) throw new Error("Invalid quantity");
  if (input.price < 0) throw new Error("Invalid price");

  const item = await prisma.orderItem.create({
    data: {
      orderId: input.orderId,
      menuItemId: null,
      customName: input.name.trim(),
      qty: input.qty,
      price: input.price,
      isParcelOrigin: Boolean(input.isParcelOrigin),
      priceSource: "CUSTOM",
      priceTypeId: null,
    },
  });

  await prisma.auditLog.create({
    data: {
      action: "CREATE_CUSTOM_ORDER_ITEM",
      entityId: item.id,
      reason: `Custom item added | orderId=${order.id} | name=${input.name} | qty=${input.qty} | price=${input.price}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  return item;
}

// ========== UPDATE ORDER ITEM QUANTITY (UNCHANGED - just kept for completeness) ==========
type UpdateItemQtyInput = {
  orderItemId: string;
  delta: number;
};

export async function updateOrderItemQty(input: UpdateItemQtyInput) {
  const item = await prisma.orderItem.findUnique({
    where: { id: input.orderItemId },
    include: { order: true },
  });

  if (!item) throw new Error("Order item not found");

  if (
    item.order.status === ORDER_STATUS.BILLING ||
    item.order.status === ORDER_STATUS.COMPLETED ||
    item.order.status === ORDER_STATUS.CANCELLED ||
    item.order.status === ORDER_STATUS.MERGED
  ) {
    throw new Error("Cannot modify completed/cancelled order");
  }

  const cookedAgg = await prisma.kitchenItem.aggregate({
    where: {
      orderItemId: item.id,
      status: { not: "CANCELLED" },
    },
    _sum: { qty: true },
  });

  const cookedQty = cookedAgg._sum.qty ?? 0;
  const newQty = item.qty + input.delta;

  if (newQty < cookedQty) {
    throw new Error("Cannot reduce below prepared quantity");
  }

  if (newQty <= 0) {
    if (cookedQty > 0) {
      const lastTicket = await prisma.kitchenTicket.findFirst({
        where: { orderId: item.orderId },
        orderBy: { seq: "desc" },
      });

      if (!lastTicket) {
        throw new Error("No kitchen ticket found for cancellation");
      }

      await prisma.kitchenItem.create({
        data: {
          kitchenId: lastTicket.id,
          orderItemId: item.id,
          qty: item.qty - cookedQty,
          status: "CANCELLED",
        },
      });

      await prisma.orderItem.update({
        where: { id: item.id },
        data: { qty: cookedQty },
      });

      await prisma.auditLog.create({
        data: {
          action: "CANCEL_REMAINING_ORDER_ITEM",
          entityId: item.id,
          reason: `Remaining quantity cancelled | orderId=${item.orderId}`,
          performedByUserId: getCurrentUserId(),
        },
      });

      return { cancelledRemaining: true };
    }

    await prisma.orderItem.delete({
      where: { id: item.id },
    });

    await prisma.auditLog.create({
      data: {
        action: "DELETE_ORDER_ITEM",
        entityId: item.id,
        reason: `Order item removed | orderId=${item.orderId} | delta=${input.delta}`,
        performedByUserId: getCurrentUserId(),
      },
    });

    return { removed: true };
  }

  const updated = await prisma.orderItem.update({
    where: { id: item.id },
    data: { qty: { increment: input.delta } },
  });

  await prisma.auditLog.create({
    data: {
      action: "UPDATE_ORDER_ITEM_QTY",
      entityId: updated.id,
      reason: `Order item quantity updated | orderId=${item.orderId} | delta=${input.delta} | newQty=${newQty}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  return updated;
}

// ========== UPDATE ORDER ITEM PRICE (NEW - For manager override) ==========
export async function updateOrderItemPrice(orderItemId: string, newPrice: number, reason?: string) {
  if (newPrice < 0) throw new Error("Invalid price");

  const item = await prisma.orderItem.findUnique({
    where: { id: orderItemId },
    include: { order: true, menuItem: true },
  });

  if (!item) throw new Error("Order item not found");

  if (
    item.order.status === ORDER_STATUS.BILLING ||
    item.order.status === ORDER_STATUS.COMPLETED ||
    item.order.status === ORDER_STATUS.CANCELLED
  ) {
    throw new Error("Cannot modify completed/cancelled order");
  }

  const updated = await prisma.orderItem.update({
    where: { id: orderItemId },
    data: {
      price: newPrice,
      priceSource: "OVERRIDE",
      priceTypeId: null, // Clear price type since it's manual override
    },
  });

  await prisma.auditLog.create({
    data: {
      action: "OVERRIDE_ORDER_ITEM_PRICE",
      entityId: item.id,
      reason: reason || `Price override: ${item.price} → ${newPrice} for ${item.menuItem?.name || item.customName}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  return updated;
}