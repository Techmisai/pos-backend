import { prisma } from "../../db/prisma";
import { Response } from "express";
import { Order, OrderItem, MenuItem, Bill, Payment } from "@prisma/client";

type ReceiptConfig = {
  restaurantName?: string;
  gstin?: string;
  header?: string;
  footer?: string;
  showGstBreakup?: boolean;
};

export async function generateOrderReceipt(
  orderId: string,
  res: Response
): Promise<void> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: {
        include: { menuItem: true },
      },
      bills: {
        include: { payments: true },
      },
    },
  });

  if (!order) {
    res.status(404).json({ error: "Order not found" });
    return;
  }

  const [restaurantSetting, receiptSetting] =
    await Promise.all([
      prisma.setting.findUnique({
        where: { key: "restaurant" },
      }),
      prisma.setting.findUnique({
        where: { key: "receipt" },
      }),
    ]);

  const restaurant =
    (restaurantSetting?.value as any) ?? {};

  const receipt =
    (receiptSetting?.value as any) ?? {};

  const text = buildOrderInvoiceText(
    order,
    restaurant,
    receipt
  );

  res.setHeader(
    "Content-Type",
    "text/plain; charset=utf-8"
  );
  res.setHeader("X-Receipt-Type", "ORDER");

  res.send(text);
}

function center(text: string, width: number = 32): string {
  const padding = Math.max(0, (width - text.length) / 2);
  return " ".repeat(Math.floor(padding)) + text;
}

export function buildOrderInvoiceText(
  order: Order & {
    items: (OrderItem & { menuItem: MenuItem })[];
    bills: (Bill & { payments: Payment[] })[];
  },
  restaurant: {
    name?: string;
    address?: string;
    phone?: string;
    gstin?: string;
  },
  receipt: ReceiptConfig
) {
  const money = (v: number) => `₹${v.toFixed(2)}`;
  const bill = order.bills[0] ?? null;

  const lines: string[] = [];

  // ───── RESTAURANT HEADER ─────
  lines.push(center(restaurant.name || "RESTAURANT"));
  if (restaurant.address) lines.push(center(restaurant.address));
  if (restaurant.gstin) lines.push(center(`GSTIN: ${restaurant.gstin}`));
  if (restaurant.phone) lines.push(center(`Ph: ${restaurant.phone}`));

  lines.push("--------------------------------");
  lines.push(center("ORDER INVOICE"));
  lines.push("--------------------------------");

  // ───── ORDER META ─────
  lines.push(`Order: ${order.id.slice(-6)}`);
  lines.push(`Type: ${order.orderType}`);
  if (order.tableNo) lines.push(`Table: ${order.tableNo}`);
  lines.push(`Status: ${order.status}`);
  lines.push(`Date: ${order.createdAt.toLocaleString()}`);
  lines.push("--------------------------------");

  // ───── ITEMS ─────
  let subtotal = 0;

  order.items.forEach(i => {
    const total = i.qty * i.price;
    subtotal += total;

    lines.push(i.menuItem.name);
    lines.push(
      `  ${i.qty} x ${money(i.price)} = ${money(total)}`
    );
  });

  lines.push("--------------------------------");

  // ───── TOTALS ─────
  lines.push(`Subtotal: ${money(subtotal)}`);

  if (bill && bill.gstRate > 0) {
    const half = bill.gstAmount / 2;
    lines.push(`CGST (${bill.gstRate / 2}%): ${money(half)}`);
    lines.push(`SGST (${bill.gstRate / 2}%): ${money(half)}`);
  }

  if (bill) {
    lines.push("--------------------------------");
    lines.push(`TOTAL: ${money(bill.total)}`);
  }

  // ───── PAYMENTS ─────
  if (bill?.payments.length) {
    lines.push("--------------------------------");
    bill.payments.forEach(p => {
      lines.push(`${p.mode}: ${money(p.amount)}`);
    });
  }

  lines.push("--------------------------------");
  lines.push(
    center(
      receipt.footer ||
        "This is a computer generated invoice"
    )
  );

  lines.push("\n\n");

  return lines.join("\n");
}