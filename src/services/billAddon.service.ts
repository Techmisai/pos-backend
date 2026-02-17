import { prisma } from "../db/prisma";
import { recalculateBill } from "./recalculateBill.service";

export async function addAddonToBill(billId: string, typeId: string) {
  const bill = await prisma.bill.findUnique({
    where: { id: billId },
  });

  if (!bill) throw new Error("Bill not found");
  
  if (bill.status !== "UNPAID") throw new Error("Cannot modify paid bill");

  const type = await prisma.addonType.findUnique({
    where: { id: typeId },
  });

  if (!type || !type.isActive)
    throw new Error("Invalid addon");

  const existing = await prisma.billAddon.findFirst({
    where: { billId, typeId },
  });

  if (existing) {
    await prisma.billAddon.update({
      where: { id: existing.id },
      data: { quantity: { increment: 1 } },
    });
  }

  else {
    await prisma.billAddon.create({
      data: {
        billId,
        typeId,
        quantity: 1,
        amount: type.amount,
      },
    });
  }

  return recalculateBill(billId);
}

export async function removeAddonFromBill(addonId: string) {
  const addon = await prisma.billAddon.findUnique({
    where: { id: addonId },
    include: { bill: true },
  });

  if (!addon) throw new Error("Addon not found");

  if (addon.bill.status !== "UNPAID") throw new Error("Cannot modify paid bill");

  if (addon.quantity > 1) {
    await prisma.billAddon.update({
      where: { id: addonId },
      data: { quantity: { decrement: 1 } },
    });
  }

  else {
    await prisma.billAddon.delete({
      where: { id: addonId },
    });
  }

  return recalculateBill(addon.billId);
}

export async function setAddonQuantity(addonId: string, qty: number) {
  if (qty < 1) throw new Error("Invalid quantity");

  const addon = await prisma.billAddon.findUnique({
    where: { id: addonId },
    include: { bill: true },
  });

  if (!addon) throw new Error("Addon not found");

  if (addon.bill.status !== "UNPAID") throw new Error("Cannot modify paid bill");

  await prisma.billAddon.update({
    where: { id: addonId },
    data: { quantity: qty },
  });

  return recalculateBill(addon.billId);
}