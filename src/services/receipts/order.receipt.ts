import { prisma } from "../../db/prisma";
import { Response } from "express";
import {
  Order,
  OrderItem,
  MenuItem,
  Bill,
  Payment,
} from "@prisma/client";
import {
  getSetting,
  ReceiptSetting,
} from "../settings.service";
import { SETTINGS_DEFAULTS } from "../settings.default";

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
        where: { status: { not: "CANCELLED" } },
        orderBy: { createdAt: "desc" },
        take: 1,
        include: {
          payments: true,
          addons: {
            include: { type: true }
          }
        }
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

  const receipt = await getSetting<ReceiptSetting>(
    "receipt",
    SETTINGS_DEFAULTS.receipt
  );

  const text = buildOrderInvoiceText(order, receipt);

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("X-Receipt-Type", "ORDER");
  res.send(text);
}

/* ───────── HELPERS ───────── */

function center(text: string, width = 32): string {
  const padding = Math.max(
    0,
    Math.floor((width - text.length) / 2)
  );
  return " ".repeat(padding) + text;
}

/* ───────── BUILDER ───────── */

export function buildOrderInvoiceText(
  order: Order & {
    items: (OrderItem & { menuItem: MenuItem })[];
    bills: (Bill & {
      payments: Payment[];
      addons: {
        quantity: number;
        amount: number;
        type: { name: string };
      }[];
    })[];
  },
  receipt: ReceiptSetting
) {
  const money = (v: number) => `₹${v.toFixed(2)}`;
  const bill = order.bills[0] ?? null;

  const lines: string[] = [];

  /* ───── HEADER ───── */
  if (receipt.header) {
    lines.push(
      center(`${receipt.header} ${receipt.restaurantName}`)
    );
  }

  if (receipt.gstin) {
    lines.push(center(`GSTIN: ${receipt.gstin}`));
  }

  lines.push("--------------------------------");
  lines.push(center("ORDER INVOICE"));
  lines.push("--------------------------------");

  /* ───── ORDER META ───── */
  lines.push(`Order: ${order.id.slice(-6)}`);

  if (order.orderType === "QO" && order.qoType) {
    lines.push(`Type: QO (${order.qoType})`);
  } else {
    lines.push(`Type: ${order.orderType}`);
  }

  if (order.tableNo) lines.push(`Table: ${order.tableNo}`);
  lines.push(`Status: ${order.status}`);
  lines.push(
    `Date: ${order.createdAt.toLocaleString()}`
  );

  lines.push("--------------------------------");

  /* ───── ITEMS ───── */
  let subtotal = 0;

  order.items.forEach((i) => {
    const total = i.qty * i.price;
    subtotal += total;

    lines.push(i.menuItem.name);
    lines.push(
      `  ${i.qty} x ${money(i.price)} = ${money(total)}`
    );
  });

  lines.push("--------------------------------");
  lines.push(`Subtotal: ${money(subtotal)}`);

  if (bill && bill.parcelCharge > 0) {
    lines.push(`Parcel: ${money(bill.parcelCharge)}`);
  }

  if (bill && bill.serviceCharge > 0) {
    lines.push(`Service Charge: ${money(bill.serviceCharge)}`);
  }

  /* ───── ADDONS ───── */

  let addonTotal = 0;

  if (bill && bill.addons?.length) {
    lines.push("--------------------------------");
    lines.push("Addons:");

    for (const a of bill.addons) {
      const total = a.quantity * a.amount;
      addonTotal += total;
      lines.push(`${a.type.name} x${a.quantity}  ${money(total)}`);
    }
  }

  const parcel = bill?.parcelCharge ?? 0;
  const service = bill?.serviceCharge ?? 0;

  const taxable = subtotal + parcel + service + addonTotal;

  if (bill && receipt.showGstBreakup && bill.gstRate > 0) {
    lines.push("--------------------------------");
    lines.push(`Taxable Amount: ${money(taxable)}`);

    const half = bill.gstAmount / 2;

    lines.push(`CGST (${bill.gstRate / 2}%): ${money(half)}`);
    lines.push(`SGST (${bill.gstRate / 2}%): ${money(half)}`);
  }

  if (bill) {
    lines.push("--------------------------------");
    lines.push(`TOTAL: ${money(bill.total)}`);
  }

  /* ───── PAYMENTS ───── */
  // if (bill?.payments.length) {
  //   lines.push("--------------------------------");
  //   bill.payments.forEach((p) => {
  //     lines.push(`${p.mode}: ${money(p.amount)}`);
  //   });
  // }

  lines.push("--------------------------------");

  if (receipt.footer) {
    lines.push(center(receipt.footer));
  }

  lines.push("\n\n");

  return lines.join("\n");
}