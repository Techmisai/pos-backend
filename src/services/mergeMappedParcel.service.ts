import { prisma } from "../db/prisma";
import { mergeOrders } from "./orderMerge.service";

export async function mergeMappedParcelBeforeBilling(dineInOrderId: string) {

  const mapping = await prisma.orderMapping.findUnique({
    where: { dineInOrderId },
  });

  if (!mapping) return;

  const parcel = await prisma.order.findUnique({
    where: { id: mapping.parcelOrderId },
    include: { items: true },
  });

  if (!parcel) return;

  if (parcel.items.length === 0) {
    await prisma.order.delete({ where: { id: parcel.id } });
    await prisma.orderMapping.delete({ where: { dineInOrderId } });
    return;
  }

  await mergeOrders(parcel.id, dineInOrderId);

  await prisma.orderMapping.delete({
    where: { dineInOrderId },
  });
}