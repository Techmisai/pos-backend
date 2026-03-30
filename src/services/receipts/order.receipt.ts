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

export async function generateOrderReceipt(
  orderId: string,
  res: Response,
  options?: { isPreview?: boolean }
): Promise<void> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: {
        include: { menuItem: true },
      },
      assignments: {
        include: {
          user: {
            select: {
              name: true,
              sequence: true,
            },
          },
        },
      },
      bills: {
        where: { status: { not: "CANCELLED" } },
        orderBy: { createdAt: "desc" },
        take: 1,
        include: {
          payments: true,
          addons: {
            include: { type: true },
          },
        },
      },
    },
  });

  if (!order) {
    res.status(404).json({ error: "Order not found" });
    return;
  }

  if (order.status !== "COMPLETED" && !options?.isPreview) {
    res.status(400).json({
      error: "Receipt can be generated only for completed orders",
    });
    return;
  }

  const receipt = await getSetting<ReceiptSetting>(
    "receipt",
    SETTINGS_DEFAULTS.receipt
  );

  const text = buildOrderInvoiceText(order as any, receipt);

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("X-Receipt-Type", "ORDER");
  res.send(text);
}

function center(text: string, width = 32): string {
  const padding = Math.max(
    0,
    Math.floor((width - text.length) / 2)
  );
  return " ".repeat(padding) + text;
}

function formatItemLine(
  name: string,
  qty: number,
  price: number,
  width = 32
) {
  const total = qty * price;
  const left = `${name} ${qty}x`;
  const right = `₹${total}`;
  const space = Math.max(1, width - left.length - right.length);
  return left + " ".repeat(space) + right;
}

function groupItems(
  items: (OrderItem & { menuItem: MenuItem; priceSource: string })[]
) {
  const map = new Map<string, (OrderItem & { menuItem: MenuItem })[]>();

  for (const i of items) {
    const key = [
      i.menuItemId,
      i.price,
      i.isParcelOrigin ? 1 : 0,
      i.priceSource ?? "NORMAL",
    ].join("|");

    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(i);
  }

  return Array.from(map.values()).map((rows) => {
    const qty = rows.reduce((s, r) => s + r.qty, 0);
    return {
      item: rows[0],
      qty,
    };
  });
}

export function buildOrderInvoiceText(
  order: Order & {
    assignments: {
      role: string;
      user: { name: string; sequence: number };
    }[];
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
  const money = (v: number) => `₹${v}`;
  const bill = order.bills[0] ?? null;

  const waiter = order.assignments.find(
    (a) => a.role === "WAITER"
  );

  const cashier = order.assignments.find(
    (a) => a.role === "CASHIER"
  );

  const lines: string[] = [];

  if (receipt.header) {
    lines.push(center(`${receipt.header} ${receipt.restaurantName}`));
  }

  if (receipt.gstin) {
    lines.push(center(`GSTIN: ${receipt.gstin}`));
  }

  lines.push("--------------------------------");
  lines.push(center("ORDER INVOICE"));
  lines.push("--------------------------------");

  lines.push(`Order: ${order.id.slice(-6)} - ${order.sequence}`);

  if (order.orderType === "QO" && order.qoType) {
    lines.push(`Type: QO (${order.qoType})`);
  } else {
    lines.push(`Type: ${order.orderType}`);
  }

  if (order.tableNo) lines.push(`Table: ${order.tableNo}`);
  lines.push(`Date: ${order.createdAt.toLocaleString()}`);

  if (waiter?.user) {
    lines.push(
      `Waiter: ${waiter.user.name} (${waiter.user.sequence})`
    );
  }

  if (cashier?.user) {
    lines.push(
      `Cashier: ${cashier.user.name} (${cashier.user.sequence})`
    );
  }

  lines.push("--------------------------------");

  const dineItems = order.items.filter((i) => !i.isParcelOrigin);
  const parcelItems = order.items.filter((i) => i.isParcelOrigin);

  let foodTotal = 0;

  if (dineItems.length) {
    for (const g of groupItems(dineItems as any)) {
      const total = g.qty * g.item.price;
      foodTotal += total;

      lines.push(
        formatItemLine(
          g.item.menuItem?.name ??
            g.item.customName ??
            "Custom Item",
          g.qty,
          g.item.price
        )
      );
    }

    lines.push("--------------------------------");
  }

  if (parcelItems.length) {
    lines.push("PARCEL");
    lines.push("--------------------------------");

    for (const g of groupItems(parcelItems as any)) {
      const total = g.qty * g.item.price;
      foodTotal += total;

      lines.push(
        formatItemLine(
          g.item.menuItem?.name ??
            g.item.customName ??
            "Custom Item",
          g.qty,
          g.item.price
        )
      );
    }

    lines.push("--------------------------------");
  }

  lines.push(`Food Total: ${money(foodTotal)}`);

  let addonTotal = 0;

  if (bill && bill.addons?.length) {
    lines.push("--------------------------------");
    lines.push("Addons");

    for (const a of bill.addons) {
      const total = a.quantity * a.amount;
      addonTotal += total;

      lines.push(
        `${a.type.name} x${a.quantity}  ${money(total)}`
      );
    }
  }

  if (addonTotal > 0) {
    lines.push("--------------------------------");
    lines.push(`Addons Total: ${money(addonTotal)}`);
  }

  if (bill && bill.parcelCharge > 0) {
    lines.push(`Parcel Charge: ${money(bill.parcelCharge)}`);
  }

  if (bill && bill.serviceCharge > 0) {
    lines.push(`Service Charge: ${money(bill.serviceCharge)}`);
  }

  if (bill && receipt.showGstBreakup && bill.gstRate > 0) {
    const taxable = bill.subtotal + bill.parcelCharge;

    lines.push("--------------------------------");
    lines.push(`Taxable: ${money(taxable)}`);

    const cgst = Math.floor(bill.gstAmount / 2);
    const sgst = bill.gstAmount - cgst;

    lines.push(
      `CGST (${bill.gstRate / 2}%): ${money(cgst)}`
    );
    lines.push(
      `SGST (${bill.gstRate / 2}%): ${money(sgst)}`
    );
  }

  if (bill) {
    lines.push("--------------------------------");
    lines.push(`TOTAL: ${money(bill.total)}`);
  }

  lines.push("--------------------------------");

  if (receipt.footer) {
    lines.push(center(receipt.footer));
  }

  lines.push("\n\n");

  return lines.join("\n");
}