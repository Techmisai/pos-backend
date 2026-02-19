import { prisma } from "../db/prisma";

export async function assertPosEditableOrder(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { source: true, status: true },
  });

  if (!order) {
    throw new Error("Order not found");
  }

  if (order.source !== "POS") {
    throw new Error("External orders cannot be modified from POS");
  }

  if (["COMPLETED", "CANCELLED", "MERGED"].includes(order.status)) {
    throw new Error("Order already closed");
  }
}