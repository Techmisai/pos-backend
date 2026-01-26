import { prisma } from "../db/prisma";
import { pushOutbox } from "../sync/outbox";

export async function closeDay(date: Date) {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);

  const end = new Date(start);
  end.setDate(end.getDate() + 1);

  const existingDayClose = await prisma.dayClose.findFirst({
    where: { date: start },
  });

  if (existingDayClose) {
    throw new Error("Day already closed");
  }

  const payments = await prisma.payment.findMany({
    where: { createdAt: { gte: start, lt: end } },
  });

  const totals = payments.reduce(
    (a, p) => {
      a.total += p.amount;
      if (p.mode === "CASH") a.cash += p.amount;
      if (p.mode === "UPI") a.upi += p.amount;
      if (p.mode === "CARD") a.card += p.amount;
      return a;
    },
    { total: 0, cash: 0, upi: 0, card: 0 }
  );

  const dayClose = await prisma.dayClose.create({
    data: {
      date: start,
      totalSales: totals.total,
      cashTotal: totals.cash,
      upiTotal: totals.upi,
      cardTotal: totals.card,
    },
  });

  await pushOutbox({
    entityType: "DAY_CLOSE",
    entityId: dayClose.id,
    action: "CREATE",
    payload: dayClose,
  });

  return dayClose;
}