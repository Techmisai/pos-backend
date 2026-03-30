import { prisma } from "../db/prisma";
import { ORDER_STATUS } from "../constants";
import { pushOutbox } from "../sync/outbox";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";
import { getNextOrderSequence } from "../utils/getNextOrderSequence";

type CreateOrderInput = {
  orderType: string;
  tableNo?: string;
  qoType?: string;
};

export async function createOrder(input: CreateOrderInput) {
  return await prisma.$transaction(async (tx) => {
    const activeSession = await tx.session.findFirst({
      where: { isActive: true },
    });

    const sessionSnapshot = activeSession?.name ?? "UNKNOWN";

    if (input.orderType === "QO") {
      if (!input.qoType || !["PARCEL", "REGULAR"].includes(input.qoType)) {
        throw new Error("Invalid QO type");
      }
    }

    if (input.orderType !== "QO" && input.qoType) {
      throw new Error("qoType allowed only for QO orders");
    }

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

    const order = await tx.order.create({
      data: {
        orderType: input.orderType,
        qoType: input.orderType === "QO" ? input.qoType : null,
        status: ORDER_STATUS.CREATED,
        tableNo: input.tableNo?.trim(),
        session: sessionSnapshot,
        sequence,
      },
    });

    if (input.orderType === "DINE_IN" && input.tableNo) {
      await tx.table.update({
        where: { name: input.tableNo },
        data: { status: "OCCUPIED" },
      });
    }

    await tx.auditLog.create({
      data: {
        action: "CREATE_ORDER",
        entityId: order.id,
        reason: "Order created",
        performedByUserId: getCurrentUserId(),
      },
    });

    await pushOutbox({
      entityType: "ORDER",
      entityId: order.id,
      action: "CREATE",
      payload: order,
    });

    return order;
  });
}