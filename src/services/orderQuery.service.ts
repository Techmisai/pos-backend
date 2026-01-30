import { prisma } from "../db/prisma";

export async function getOrderWithBill(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: {
        include: {
          menuItem: true,
        },
      },
      bills: {
        where: { status: { not: "CANCELLED" } },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  if (!order) {
    throw new Error("Order not found");
  }

  return {
    order,
    items: order.items,
    bill: order.bills[0] ?? null,
  };
}

export async function completeDeliveryOrder(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
  });

  if (!order) {
    throw new Error("Order not found");
  }

  if (order.orderType !== "DELIVERY") {
    throw new Error("Not a delivery order");
  }

  if (order.isDeliveryOrderCompleted) {
    return order;
  }

  const updated = await prisma.order.update({
    where: { id: orderId },
    data: {
      isDeliveryOrderCompleted: true,
      status: "COMPLETED",
    },
  });

  return updated;
}