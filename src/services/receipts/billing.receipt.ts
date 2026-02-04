import { Bill, OrderItem, MenuItem } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { Response } from "express";
import {
  getSetting,
  ReceiptSetting,
} from "../../services/settings.service";
import { SETTINGS_DEFAULTS } from "../settings.default";

/* =========================
   HTTP HANDLER
========================= */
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

  const receipt = await getSetting<ReceiptSetting>(
    "receipt",
    SETTINGS_DEFAULTS.receipt
  );

  const text = buildThermalReceipt(bill, receipt);

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("X-Receipt-Type", "BILLING");
  res.send(text);
}

/* =========================
   RECEIPT BUILDER
========================= */
export function buildThermalReceipt(
  bill: Bill & {
    order: {
      items: (OrderItem & {
        menuItem: MenuItem;
      })[];
    };
  },
  receipt: ReceiptSetting
) {
  const WIDTH = 32;
  const lines: string[] = [];

  /* ---------- HEADER ---------- */
  if (receipt.restaurantName)
    lines.push(center(receipt.restaurantName, WIDTH));

  lines.push("-".repeat(WIDTH));
  lines.push(`Order: ${bill.orderId.slice(-6)}`);
  lines.push(`Bill: ${bill.id.slice(-6)}`);
  lines.push(`Date: ${bill.createdAt.toLocaleString()}`);
  lines.push("-".repeat(WIDTH));

  /* ---------- ITEMS ---------- */
  for (const item of bill.order.items) {
    const label = `  * ${item.menuItem.name} x  ${item.qty}`;

    // Fits in one line
    if (label.length <= WIDTH) {
      lines.push(label);
    }
    else {
      wrapText(item.menuItem.name, WIDTH).forEach(l =>
        lines.push(l)
      );
      lines.push(`x${item.qty}`);
    }
  }

  lines.push("-".repeat(WIDTH));

  lines.push("\n\n");
  return lines.join("\n");
}

/* =========================
   HELPERS
========================= */
function center(text: string, width = 32) {
  const pad = Math.max(
    0,
    Math.floor((width - text.length) / 2)
  );
  return " ".repeat(pad) + text;
}

function wrapText(text: string, width: number) {
  const lines: string[] = [];
  let current = "";

  for (const word of text.split(" ")) {
    if ((current + word).length > width) {
      lines.push(current.trimEnd());
      current = word + " ";
    } else {
      current += word + " ";
    }
  }

  if (current.trim()) lines.push(current.trimEnd());
  return lines;
}