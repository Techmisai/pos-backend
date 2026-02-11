import { prisma } from "../db/prisma";
import { ORDER_STATUS } from "../constants";
import { pushOutbox } from "../sync/outbox";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";

type CreateOrderInput = {
  orderType: string;
  tableNo?: string;
  qoType?: string;
};

export async function createOrder(input: CreateOrderInput) {
  const activeSession = await prisma.session.findFirst({
    where: { isActive: true },
  });

  const sessionSnapshot = activeSession?.name ?? "UNKNOWN";

  if (input.orderType === "QO") {
    if (!input.qoType || !["PARCEL", "SELF_SERVICE"].includes(input.qoType)) {
      throw new Error("Invalid QO type");
    }
  }

  if (input.orderType !== "QO" && input.qoType) {
    throw new Error("qoType allowed only for QO orders");
  }

  if (input.orderType === "DINE_IN" && input.tableNo) {
    const existing = await prisma.order.findFirst({
      where: {
        tableNo: input.tableNo,
        status: ORDER_STATUS.CREATED,
      },
    });

    if (existing) {
      throw new Error("Active order already exists for this table");
    }
  }

  const order = await prisma.order.create({
    data: {
      orderType: input.orderType,
      qoType: input.orderType === "QO" ? input.qoType : null,
      status: ORDER_STATUS.CREATED,
      tableNo: input.tableNo?.trim(),
      session: sessionSnapshot,
    },
  });

  if (input.orderType === "DINE_IN" && input.tableNo) {
    await prisma.table.update({
      where: { name: input.tableNo },
      data: { status: "OCCUPIED" },
    });
  }

  await prisma.auditLog.create({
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
}