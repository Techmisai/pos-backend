import { Router } from "express";
import { prisma } from "../db/prisma";
import { closeDay } from "../services/dayClose.service";

const router = Router();

router.post("/day-close", async (_req, res) => {
  try {
    const report = await closeDay(new Date());
    res.json(report);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.get("/summary", async (_req, res) => {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const bills = await prisma.bill.findMany({ where: { createdAt: { gte: todayStart }, status: "PAID" } });

  const salesSummary = bills.reduce(
    (a, b) => { a.gross += b.total; a.net += b.total; return a; },
    { gross: 0, refund: 0, net: 0, cash: 0, upi: 0, card: 0 }
  );

  const payments = await prisma.payment.findMany({ where: { createdAt: { gte: todayStart } } });

  payments.forEach((p) => {
    if (p.amount > 0) {
      if (p.mode === "CASH") salesSummary.cash += p.amount;
      if (p.mode === "UPI") salesSummary.upi += p.amount;
      if (p.mode === "CARD") salesSummary.card += p.amount;
    }
  });

  const refundsAgg = await prisma.refund.aggregate({ where: { createdAt: { gte: todayStart } }, _sum: { amount: true } });
  salesSummary.refund = refundsAgg._sum.amount ?? 0;
  salesSummary.net -= salesSummary.refund;

  const lastDayClose = await prisma.dayClose.findFirst({ orderBy: { date: "desc" } });
  const audits = await prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 30 });

  res.json({ date: todayStart, sales: salesSummary, lastDayClose, audits });
});

router.get("/sales-graph", async (_req, res) => {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const payments = await prisma.payment.findMany({
    where: { createdAt: { gte: todayStart }, amount: { gt: 0 } },
    select: { amount: true, createdAt: true },
  });

  const buckets: Record<string, number> = {};
  payments.forEach((p) => {
    const hour = p.createdAt.getHours().toString().padStart(2, "0") + ":00";
    if (!buckets[hour]) buckets[hour] = 0;
    buckets[hour] += p.amount;
  });

  const graph = Object.entries(buckets).map(([time, sales]) => ({ time, sales }));
  res.json(graph);
});

router.get("/employee-sales", async (_req, res) => {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const bills = await prisma.bill.findMany({
    where: { status: "PAID", createdAt: { gte: todayStart } },
    include: { order: { include: { assignments: { include: { user: { select: { id: true, name: true, sequence: true } } } } } } },
  });

  const employeeMap: Record<string, { userId: string; name: string; sequence: number; role: string; totalOrders: number; totalSales: number }> = {};

  bills.forEach((bill) => {
    bill.order.assignments.forEach((a) => {
      const key = `${a.user.id}_${a.role}`;
      if (!employeeMap[key]) {
        employeeMap[key] = { userId: a.user.id, name: a.user.name, sequence: a.user.sequence ?? 0, role: a.role, totalOrders: 0, totalSales: 0 };
      }
      employeeMap[key].totalOrders += 1;
      employeeMap[key].totalSales += bill.total;
    });
  });

  const result = Object.values(employeeMap).sort((a, b) => b.totalSales - a.totalSales);
  res.json(result);
});

router.get("/top-items", async (_req, res) => {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const items = await prisma.orderItem.groupBy({
    by: ["menuItemId"],
    where: { order: { createdAt: { gte: todayStart }, status: { not: "CANCELLED" } }, menuItemId: { not: null } },
    _sum: { qty: true },
    orderBy: { _sum: { qty: "desc" } },
    take: 10,
  });

  const menuItems = await prisma.menuItem.findMany({ where: { id: { in: items.map((i) => i.menuItemId) } }, select: { id: true, name: true } });
  const menuMap = Object.fromEntries(menuItems.map((m) => [m.id, m.name]));

  const result = items.map((i) => ({ name: menuMap[i.menuItemId!] ?? "Unknown", qty: i._sum.qty ?? 0 }));
  res.json(result);
});

export default router;