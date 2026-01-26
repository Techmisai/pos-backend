import { Bill, OrderItem, MenuItem } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { Response } from "express";

type ReceiptConfig = {
  restaurantName?: string;
  gstin?: string;
  header?: string;
  footer?: string;
  showGstBreakup?: boolean;
};

export async function generateBillingReceipt(
  billId: string,
  res: Response
): Promise<void> {
  const bill = await prisma.bill.findUnique({
    where: { id: billId },
    include: {
      order: {
        include: {
          items: {
            include: {
              menuItem: true,
            },
          },
        },
      },
    },
  });

  if (!bill) {
    res.status(404).json({ error: "Bill not found" });
    return;
  }

  const receiptSetting = await prisma.setting.findUnique({
    where: { key: "receipt" },
  });

  const receiptCfg =
    (receiptSetting?.value as {
      restaurantName?: string;
      gstin?: string;
      header?: string;
      footer?: string;
      showGstBreakup?: boolean;
    }) ?? {};

  const text = buildThermalReceipt(bill, receiptCfg);

  res.setHeader(
    "Content-Type",
    "text/plain; charset=utf-8"
  );
  res.setHeader("X-Receipt-Type", "BILLING");

  res.send(text);
}

export function buildThermalReceipt(
  bill: Bill & {
    order: {
      items: (OrderItem & {
        menuItem: MenuItem;
      })[];
    };
  },
  receipt: ReceiptConfig
) {
  const money = (v: number) => `₹${v.toFixed(2)}`;

  const lines: string[] = [];

  // ───── HEADER ─────
  lines.push(center(receipt.header || "RECEIPT"));
  lines.push("--------------------------------");

  // ───── META ─────
  lines.push(`Bill: ${bill.id.slice(-6)}`);
  lines.push(`Date: ${bill.createdAt.toLocaleString()}`);
  lines.push("--------------------------------");

  // ───── ITEMS ─────
  bill.order.items.forEach((i) => {
    lines.push(
      `${i.menuItem.name}`
    );
    lines.push(
      `  ${i.qty} x ${money(i.price)} = ${money(i.qty * i.price)}`
    );
  });

  lines.push("--------------------------------");

  // ───── TOTALS ─────
  // lines.push(`Subtotal: ${money(bill.subtotal)}`);

  // if (bill.gstRate > 0) {
  //   if (receipt.showGstBreakup) {
  //     const half = bill.gstAmount / 2;
  //     lines.push(`CGST: ${money(half)}`);
  //     lines.push(`SGST: ${money(half)}`);
  //   } else {
  //     lines.push(`GST: ${money(bill.gstAmount)}`);
  //   }
  // }

  lines.push(`TOTAL: ${money(bill.total)}`);
  lines.push("--------------------------------");

  // ───── FOOTER ─────
  lines.push(center(receipt.footer || "Thank you!"));
  lines.push("\n\n"); // paper feed

  return lines.join("\n");
}

function center(text: string, width = 32) {
  const pad = Math.max(0, Math.floor((width - text.length) / 2));
  return " ".repeat(pad) + text;
}