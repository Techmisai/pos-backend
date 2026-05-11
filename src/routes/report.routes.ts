import { Router } from "express";
import { prisma } from "../db/prisma";
import { getMonthRange } from "../utils/reportDate";

const router = Router();

router.get("/day-closes", async (_req, res) => {
  const list = await prisma.dayClose.findMany({ orderBy: { date: "desc" } });
  res.json(list);
});

router.get("/sales", async (req, res) => {
  const { from, to } = req.query as { from?: string; to?: string };
  const where: any = { status: "PAID" };

  if (from && to) where.createdAt = { gte: new Date(from), lte: new Date(to) };

  const bills = await prisma.bill.findMany({ where });
  const summary = bills.reduce(
    (a, b) => { a.gross += b.total; a.net += b.total; return a; },
    { gross: 0, refund: 0, net: 0, cash: 0, upi: 0, card: 0 }
  );

  const refundWhere: any = {};
  if (from && to) refundWhere.createdAt = { gte: new Date(from), lte: new Date(to) };

  const refundsAgg = await prisma.refund.aggregate({ where: refundWhere, _sum: { amount: true } });
  summary.refund = refundsAgg._sum.amount ?? 0;
  summary.net -= summary.refund;

  res.json(summary);
});

router.get("/audit", async (_req, res) => {
  const logs = await prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
  res.json(logs);
});

router.get("/orders", async (req, res) => {
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize ?? 50)));

  if (!year || !month) return res.status(400).json({ error: "year and month are required" });

  const { start, end } = getMonthRange(year, month);
  const skip = (page - 1) * pageSize;
  const whereOrders = { createdAt: { gte: start, lt: end } };

  const [orders, totalOrders] = await prisma.$transaction([
    prisma.order.findMany({
      where: whereOrders, orderBy: { createdAt: "desc" }, skip, take: pageSize,
      include: { items: true, bills: { where: { status: "PAID" } }, assignments: { include: { user: { select: { id: true, name: true, role: true, sequence: true } } } } },
    }),
    prisma.order.count({ where: whereOrders }),
  ]);

  const data = orders.map((order) => {
    const paidBill = order.bills[0] ?? null;
    const employees = order.assignments.map((a) => a.user ? `${a.role}: ${a.user.sequence ?? "-"} - ${a.user.name ?? "-"}` : null).filter(Boolean).join(", ");

    return { ...order, subtotal: paidBill?.subtotal ?? 0, gstAmount: paidBill?.gstAmount ?? 0, totalAmount: paidBill?.total ?? 0, employees: employees || null };
  });

  const billSummary = await prisma.bill.aggregate({ _sum: { subtotal: true, gstAmount: true, total: true }, where: { status: "PAID", createdAt: { gte: start, lt: end } } });

  res.json({
    meta: { year, month, page, pageSize, totalOrders, totalPages: Math.ceil(totalOrders / pageSize) },
    summary: { subtotal: billSummary._sum.subtotal ?? 0, gstAmount: billSummary._sum.gstAmount ?? 0, totalSales: billSummary._sum.total ?? 0 },
    data,
  });
});

router.get("/employee-orders", async (req, res) => {
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  const role = req.query.role as string | undefined;
  const userId = req.query.userId as string | undefined;

  if (!year || !month) return res.status(400).json({ error: "year and month are required" });

  const { start, end } = getMonthRange(year, month);
  const whereAssignments: any = { order: { createdAt: { gte: start, lt: end } } };
  if (role) whereAssignments.role = role;
  if (userId) whereAssignments.userId = userId;

  const assignments = await prisma.orderAssignment.findMany({
    where: whereAssignments,
    include: { user: { select: { id: true, name: true, role: true, sequence: true } }, order: { include: { bills: { where: { status: "PAID" } } } } },
  });

  const reportMap = new Map();
  for (const a of assignments) {
    const key = a.user.id;
    const paidBill = a.order.bills[0];

    if (!reportMap.has(key)) {
      reportMap.set(key, { userId: a.user.id, name: a.user.name, role: a.user.role, sequence: a.user.sequence, totalOrders: 0, subtotal: 0, gstAmount: 0, totalSales: 0 });
    }
    const row = reportMap.get(key);
    row.totalOrders += 1;
    if (paidBill) { row.subtotal += paidBill.subtotal; row.gstAmount += paidBill.gstAmount; row.totalSales += paidBill.total; }
  }

  res.json({ meta: { year, month, role: role ?? null, userId: userId ?? null }, data: Array.from(reportMap.values()) });
});

router.get("/order-items", async (req, res) => {
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(500, Math.max(1, Number(req.query.pageSize ?? 100)));

  if (!year || !month) return res.status(400).json({ error: "year and month are required" });

  const { start, end } = getMonthRange(year, month);
  const skip = (page - 1) * pageSize;
  const where = { order: { createdAt: { gte: start, lt: end } } };

  const [data, total] = await prisma.$transaction([
    prisma.orderItem.findMany({ where, skip, take: pageSize, orderBy: { order: { createdAt: "desc" } }, include: { menuItem: { select: { id: true, name: true } }, order: { select: { id: true, orderType: true, status: true, tableNo: true, session: true, createdAt: true } } } }),
    prisma.orderItem.count({ where }),
  ]);

  res.json({ meta: { year, month, page, pageSize, total, totalPages: Math.ceil(total / pageSize) }, data });
});

router.get("/bills", async (req, res) => {
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(500, Math.max(1, Number(req.query.pageSize ?? 100)));

  if (!year || !month) return res.status(400).json({ error: "year and month are required" });

  const { start, end } = getMonthRange(year, month);
  const skip = (page - 1) * pageSize;
  const where = { createdAt: { gte: start, lt: end } };

  const [bills, total] = await prisma.$transaction([
    prisma.bill.findMany({ where, skip, take: pageSize, orderBy: { createdAt: "desc" }, include: { order: { select: { id: true, orderType: true, status: true, tableNo: true, session: true, createdAt: true } }, payments: { select: { amount: true, mode: true, createdAt: true } } } }),
    prisma.bill.count({ where }),
  ]);

  const data = bills.map((b) => {
    const paidAmount = b.payments.reduce((sum, p) => sum + p.amount, 0);
    return { billId: b.id, billStatus: b.status, billTotal: b.total, paidAmount, balance: b.total - paidAmount, createdAt: b.createdAt, order: b.order, payments: b.payments };
  });

  res.json({ meta: { year, month, page, pageSize, total, totalPages: Math.ceil(total / pageSize) }, data });
});

router.get("/payments", async (req, res) => {
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(500, Math.max(1, Number(req.query.pageSize ?? 100)));

  if (!year || !month) return res.status(400).json({ error: "year and month are required" });

  const { start, end } = getMonthRange(year, month);
  const skip = (page - 1) * pageSize;

  const [data, total] = await prisma.$transaction([
    prisma.payment.findMany({ where: { createdAt: { gte: start, lt: end } }, orderBy: { createdAt: "desc" }, skip, take: pageSize, include: { bill: { include: { order: true } } } }),
    prisma.payment.count({ where: { createdAt: { gte: start, lt: end } } }),
  ]);

  res.json({ meta: { year, month, page, pageSize, total, totalPages: Math.ceil(total / pageSize) }, data });
});

router.get("/refunds", async (req, res) => {
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(500, Math.max(1, Number(req.query.pageSize ?? 100)));

  if (!year || !month) return res.status(400).json({ error: "year and month are required" });

  const { start, end } = getMonthRange(year, month);
  const skip = (page - 1) * pageSize;
  const where = { createdAt: { gte: start, lt: end } };

  const [refunds, total] = await prisma.$transaction([
    prisma.refund.findMany({ where, skip, take: pageSize, orderBy: { createdAt: "desc" }, include: { order: { select: { id: true, orderType: true, status: true, tableNo: true, session: true, createdAt: true } }, bill: { select: { id: true, total: true, status: true, createdAt: true } } } }),
    prisma.refund.count({ where }),
  ]);

  const data = refunds.map((r) => ({
    refundId: r.id, amount: r.amount, mode: r.mode, reason: r.reason, createdAt: r.createdAt, order: r.order,
    bill: r.bill ? { billId: r.bill.id, billTotal: r.bill.total, billStatus: r.bill.status, billCreatedAt: r.bill.createdAt } : null,
  }));

  res.json({ meta: { year, month, page, pageSize, total, totalPages: Math.ceil(total / pageSize) }, data });
});

export default router;