import { prisma } from "../db/prisma";
import { ORDER_STATUS } from "../constants";
import { pushOutbox } from "../sync/outbox";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";
import { getNextOrderSequence } from "../utils/getNextOrderSequence";

type CreateOrderInput = {
  orderType: string;
  tableNo?: string;
  qoType?: string;           // @deprecated - kept for backward compatibility
  orderMode?: string;        // NEW: "REGULAR", "PARCEL", "SELF_SERVICE", "PREMIUM"
  priceTypeId?: string;      // NEW: specific price type ID
};

export async function createOrder(input: CreateOrderInput) {
  return await prisma.$transaction(async (tx) => {
    const activeSession = await tx.session.findFirst({
      where: { isActive: true },
    });

    const sessionSnapshot = activeSession?.name ?? "UNKNOWN";

    // ========== BACKWARD COMPATIBILITY: Map qoType to orderMode ==========
    let orderMode = input.orderMode;
    
    if (!orderMode && input.qoType) {
      // Map old qoType to new orderMode
      if (input.qoType === "PARCEL") {
        orderMode = "PARCEL";
      } else if (input.qoType === "REGULAR") {
        orderMode = "REGULAR";
      }
    }
    
    // Default to REGULAR if not specified
    if (!orderMode) {
      orderMode = "REGULAR";
    }

    // ========== VALIDATE ORDER MODE ==========
    const validModes = ["REGULAR", "PARCEL", "SELF_SERVICE", "PREMIUM"];
    if (orderMode && !validModes.includes(orderMode)) {
      // Check if it's a custom price type code
      const customPriceType = await tx.priceType.findFirst({
        where: {
          code: orderMode,
          isActive: true,
          isDeleted: false,
        },
      });
      
      if (!customPriceType) {
        throw new Error(`Invalid order mode: ${orderMode}`);
      }
    }

    // ========== VALIDATE PRICE TYPE ==========
    let priceType = null;
    
    if (input.priceTypeId) {
      priceType = await tx.priceType.findFirst({
        where: {
          id: input.priceTypeId,
          isActive: true,
          isDeleted: false,
        },
      });
      
      if (!priceType) {
        throw new Error("Invalid or inactive price type");
      }
    } else if (orderMode && orderMode !== "REGULAR") {
      // Try to find price type by order mode code
      priceType = await tx.priceType.findFirst({
        where: {
          code: orderMode,
          isActive: true,
          isDeleted: false,
        },
      });
    }

    // ========== BACKWARD COMPATIBILITY: Handle old qoType validation ==========
    if (input.orderType === "QO") {
      // For backward compatibility
      if (input.qoType && !["PARCEL", "REGULAR"].includes(input.qoType)) {
        throw new Error("Invalid QO type");
      }
    }

    if (input.orderType !== "QO" && input.qoType) {
      throw new Error("qoType allowed only for QO orders");
    }

    // ========== CHECK EXISTING ORDER FOR TABLE ==========
    if (input.orderType === "DINE_IN" && input.tableNo) {
      const existing = await tx.order.findFirst({
        where: {
          tableNo: input.tableNo,
          status: ORDER_STATUS.CREATED,
        },
      });

      if (existing) {
        throw new Error("Active order already exists for this table");
      }
    }

    const sequence = await getNextOrderSequence(tx);

    // ========== CREATE ORDER ==========
    const order = await tx.order.create({
      data: {
        orderType: input.orderType,
        qoType: input.orderType === "QO" ? input.qoType : null, // Backward compatibility
        qoPriceMode: null, // Will be deprecated
        status: ORDER_STATUS.CREATED,
        tableNo: input.tableNo?.trim(),
        session: sessionSnapshot,
        sequence,
        // NEW FIELDS
        orderMode: orderMode,
        priceTypeId: priceType?.id ?? null,
      },
      include: {
        priceType: true,
      },
    });

    // ========== UPDATE TABLE STATUS ==========
    if (input.orderType === "DINE_IN" && input.tableNo) {
      await tx.table.update({
        where: { name: input.tableNo },
        data: { status: "OCCUPIED" },
      });
    }

    // ========== AUDIT LOG ==========
    await tx.auditLog.create({
      data: {
        action: "CREATE_ORDER",
        entityId: order.id,
        reason: `Order created | Type: ${order.orderType} | Mode: ${order.orderMode} | PriceType: ${priceType?.name ?? "Default"}`,
        performedByUserId: getCurrentUserId(),
      },
    });

    // ========== SYNC OUTBOX ==========
    await pushOutbox({
      entityType: "ORDER",
      entityId: order.id,
      action: "CREATE",
      payload: order,
    });

    return order;
  });
}

// ========== UPDATE ORDER MODE ==========
export async function updateOrderMode(orderId: string, orderMode: string, priceTypeId?: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
  });

  if (!order) throw new Error("Order not found");

  if (["COMPLETED", "CANCELLED", "MERGED"].includes(order.status)) {
    throw new Error("Cannot update closed order");
  }

  // Validate order mode
  let priceType = null;
  
  if (priceTypeId) {
    priceType = await prisma.priceType.findFirst({
      where: {
        id: priceTypeId,
        isActive: true,
        isDeleted: false,
      },
    });
    
    if (!priceType) throw new Error("Invalid price type");
  } else {
    priceType = await prisma.priceType.findFirst({
      where: {
        code: orderMode,
        isActive: true,
        isDeleted: false,
      },
    });
  }

  const updated = await prisma.order.update({
    where: { id: orderId },
    data: {
      orderMode,
      priceTypeId: priceType?.id ?? null,
    },
    include: { priceType: true },
  });

  await prisma.auditLog.create({
    data: {
      action: "UPDATE_ORDER_MODE",
      entityId: orderId,
      reason: `Order mode changed to ${orderMode}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "ORDER",
    entityId: orderId,
    action: "UPDATE_MODE",
    payload: updated,
  });

  return updated;
}