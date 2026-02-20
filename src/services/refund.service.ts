import { prisma } from "../db/prisma";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";
import { pushOutbox } from "../sync/outbox";

export async function refundOrder(input: {
  orderId: string;
  billId?: string;
  amount: number;
  mode: string;
  reason: string;
}) {
  let { orderId, billId, amount, mode, reason } = input;

  if (!orderId) {
    throw new Error("Order ID is required");
  }

  if (amount <= 0) {
    throw new Error("Invalid refund amount");
  }

  if (!reason || reason.trim().length < 1) {
    throw new Error("Refund reason required");
  }

  return await prisma.$transaction(async tx => {

    orderId = await resolveFinalOrder(tx, orderId);

    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: {
        bills: {
          include: { payments: true },
        },
      },
    });

    if (!order) {
      throw new Error("Order not found");
    }

    if (billId) {
      const valid = order.bills.some(b => b.id === billId);
      if (!valid) {
        throw new Error("Bill does not belong to final merged order");
      }

      const bill = order.bills.find(b => b.id === billId)!;

      const totalPaid = bill.payments
        .filter(p => p.amount > 0)
        .reduce((sum, p) => sum + p.amount, 0);

      const refundedAgg = await tx.refund.aggregate({
        where: { billId },
        _sum: { amount: true },
      });

      const alreadyRefunded = refundedAgg._sum.amount ?? 0;
      const refundable = totalPaid - alreadyRefunded;

      if (amount > refundable) {
        throw new Error(`Refund exceeds refundable amount (₹${refundable})`);
      }
    }

    const refund = await tx.refund.create({
      data: {
        orderId,
        billId,
        amount,
        mode,
        reason,
      },
    });

    if (billId) {
      await tx.payment.create({
        data: {
          billId,
          amount: -amount,
          mode: "REFUND",
        },
      });
    }

    const targetBillId =
      billId ??
      order.bills.find(b => b.status === "PAID")?.id;

    if (!targetBillId) {
      throw new Error("No valid paid bill found for refund accounting");
    }

    await tx.payment.create({
      data: {
        billId: targetBillId,
        amount: -amount,
        mode: mode,
      },
    });

    await tx.auditLog.create({
      data: {
        action: "REFUND_ORDER",
        entityId: refund.id,
        reason,
        performedByUserId: getCurrentUserId(),
      },
    });

    await pushOutbox({
      entityType: "REFUND",
      entityId: refund.id,
      action: "CREATE",
      payload: refund,
    });

    return refund;
  });
}

export async function getOrderHistoryForRefunds({
  days = 30,
  page = 1,
  limit = 20,
}: {
  days?: number;
  page?: number;
  limit?: number;
}) {
  const now = new Date();
  const fromDate = new Date();
  fromDate.setDate(fromDate.getDate() - days);

  const skip = (page - 1) * limit;

  const [orders, total] = await Promise.all([
    prisma.order.findMany({
      where: {
        createdAt: {
          gte: fromDate,
          lte: now,
        },
        status: {
          in: ["COMPLETED", "CANCELLED"],
        },
      },
      include: {
        items: true,
        bills: {
          where: { status: "PAID" },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
      orderBy: {
        createdAt: "desc",
      },
      skip,
      take: limit,
    }),

    prisma.order.count({
      where: {
        createdAt: {
          gte: fromDate,
          lte: now,
        },
        status: {
          in: ["COMPLETED", "CANCELLED"],
        },
      },
    }),
  ]);

  return {
    data: orders,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

async function resolveFinalOrder(tx: any, orderId: string): Promise<string> {
  let current = orderId;

  while (true) {
    const merged = await tx.orderMerge.findFirst({
      where: { sourceOrderId: current },
      select: { targetOrderId: true },
    });

    if (!merged) return current;
    current = merged.targetOrderId;
  }
}