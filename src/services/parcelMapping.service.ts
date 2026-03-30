import { prisma } from "../db/prisma";
import { getNextOrderSequence } from "../utils/getNextOrderSequence";

export async function getOrCreateParcelOrder(dineInOrderId: string) {
  const dineIn = await prisma.order.findUnique({
    where: { id: dineInOrderId },
  });

  if (!dineIn || dineIn.orderType !== "DINE_IN")
    throw new Error("Invalid dine-in order");

  if (
    dineIn.status === "COMPLETED" ||
    dineIn.status === "CANCELLED" ||
    dineIn.status === "MERGED" ||
    dineIn.status === "BILLING"
  ) {
    throw new Error("Cannot create parcel for closed order");
  }

  const existing = await prisma.orderMapping.findUnique({
    where: { dineInOrderId },
    include: { parcelOrder: true },
  });

  if (existing) return existing.parcelOrder;

  const sequence = await getNextOrderSequence();

  const parcel = await prisma.order.create({
    data: {
      orderType: "QO",
      qoType: "PARCEL",
      status: "CREATED",
      session: dineIn.session,
      sequence,
    },
  });

  await prisma.orderMapping.create({
    data: {
      dineInOrderId,
      parcelOrderId: parcel.id,
    },
  });

  return parcel;
}