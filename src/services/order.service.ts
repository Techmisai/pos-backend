import { prisma } from "../db/prisma";
import { ORDER_STATUS } from "../constants";
import { pushOutbox } from "../sync/outbox";

type CreateOrderInput = {
  orderType: string;
  tableNo?: string;
};

export async function createOrder(input: CreateOrderInput) {
  const order = await prisma.order.create({
    data: {
      orderType: input.orderType,
      status: ORDER_STATUS.CREATED,
      tableNo: input.tableNo?.trim(),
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