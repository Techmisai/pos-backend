import { prisma } from "../../db/prisma";
import { Response } from "express";
import {
  Order,
  OrderItem,
  MenuItem,
  Bill,
  Payment,
} from "@prisma/client";
import { SETTINGS_DEFAULTS } from "../settings.default";
import { getSetting } from "../settings.service";

/* ───────── TYPES ───────── */

type ReceiptConfig = {
  restaurantName: string;
  gstin?: string;
  header?: string;
  footer?: string;
  showGstBreakup: boolean;
};

/* ───────── CONTROLLER ───────── */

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

  if (order.status !== "COMPLETED") {
    res.status(400).json({
      error: "Receipt can be generated only for completed orders",
    });
    return;
  }

  // 🔐 Always load via settings system
  const rawReceipt = await getSetting<
    Partial<ReceiptConfig>
  >("receipt", SETTINGS_DEFAULTS.receipt);

  // 🛡 Normalize (VERY IMPORTANT)
  const receipt = normalizeReceipt(rawReceipt);

  const text = buildOrderInvoiceText(order, receipt);

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("X-Receipt-Type", "ORDER");
  res.send(text);
}

/* ───────── HELPERS ───────── */

function center(
  text?: string,
  width: number = 32
): string {
  const safe = text ?? "";
  const padding = Math.max(
    0,
    (width - safe.length) / 2
  );
  return " ".repeat(Math.floor(padding)) + safe;
}

function normalizeReceipt(
  receipt: Partial<ReceiptConfig>
): ReceiptConfig {
  return {
    restaurantName:
      receipt.restaurantName || "Hotel",
    gstin: receipt.gstin,
    header: receipt.header,
    footer:
      receipt.footer ||
      "This is a computer generated invoice",
    showGstBreakup:
      receipt.showGstBreakup ?? true,
  };
}

/* ───────── BUILDER ───────── */

export function buildOrderInvoiceText(
  order: Order & {
    items: (OrderItem & { menuItem: MenuItem })[];
    bills: (Bill & { payments: Payment[] })[];
  },
  receipt: ReceiptConfig
) {
  const money = (v: number) => `₹${v.toFixed(2)}`;
  const bill = order.bills[0] ?? null;

  const lines: string[] = [];

  /* ───── HEADER ───── */
  if (receipt.header) lines.push(center(`${receipt.header} ${receipt.restaurantName}`));
  // lines.push(center(receipt.restaurantName));
  if (receipt.gstin) lines.push(center(`GSTIN: ${receipt.gstin}`));

  lines.push("--------------------------------");
  lines.push(center("ORDER INVOICE"));
  lines.push("--------------------------------");

  /* ───── ORDER META ───── */
  lines.push(`Order: ${order.id.slice(-6)}`);
  lines.push(`Type: ${order.orderType}`);
  if (order.tableNo) lines.push(`Table: ${order.tableNo}`);
  lines.push(`Status: ${order.status}`);
  lines.push(
    `Date: ${order.createdAt.toLocaleString()}`
  );
  lines.push("--------------------------------");

  /* ───── ITEMS ───── */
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
  lines.push(`Subtotal: ${money(subtotal)}`);

  /* ───── GST ───── */
  if (
    receipt.showGstBreakup &&
    bill &&
    bill.gstRate > 0
  ) {
    const half = bill.gstAmount / 2;
    lines.push(
      `CGST (${bill.gstRate / 2}%): ${money(half)}`
    );
    lines.push(
      `SGST (${bill.gstRate / 2}%): ${money(half)}`
    );
  }

  /* ───── TOTAL ───── */
  if (bill) {
    lines.push("--------------------------------");
    lines.push(`TOTAL: ${money(bill.total)}`);
  }

  /* ───── PAYMENTS ───── */
  if (bill?.payments.length) {
    lines.push("--------------------------------");
    bill.payments.forEach(p => {
      lines.push(
        `${p.mode}: ${money(p.amount)}`
      );
    });
  }

  lines.push("--------------------------------");
  lines.push(center(receipt.footer));

  lines.push("\n\n");
  return lines.join("\n");
}