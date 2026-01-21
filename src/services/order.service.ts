import { prisma } from "../db/prisma";
import { ORDER_STATUS } from "../constants";
import { pushOutbox } from "../sync/outbox";

type CreateOrderInput = {
  orderType: string;
  tableNo?: string;
};

export async function createOrder(input: CreateOrderInput) {
  const activeSession = await prisma.session.findFirst({
    where: { isActive: true },
  });

  const sessionSnapshot = activeSession?.name ?? "UNKNOWN";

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

  await pushOutbox({
    entityType: "ORDER",
    entityId: order.id,
    action: "CREATE",
    payload: order,
  });

  return order;
}