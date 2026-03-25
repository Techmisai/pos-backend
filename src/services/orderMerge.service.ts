import { prisma } from "../db/prisma";
import { ORDER_STATUS } from "../constants";
import { cancelBillForMerge } from "./billing.service";
import { recalculateBillTx } from "./recalculateBill.service";

export async function mergeOrders(sourceOrderId: string, targetOrderId: string) {
  if (sourceOrderId === targetOrderId) {
    throw new Error("Cannot merge same order");
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.orderMerge.findFirst({
      where: { sourceOrderId },
    });

    if (existing) {
      throw new Error("Order already merged");
    }

    const source = await tx.order.findUnique({ where: { id: sourceOrderId } });
    const target = await tx.order.findUnique({ where: { id: targetOrderId } });

    if (!source || !target) throw new Error("Order not found");

    const closed = [
      ORDER_STATUS.COMPLETED,
      ORDER_STATUS.CANCELLED,
      ORDER_STATUS.MERGED,
    ];

    if (
      closed.includes(source.status as any) ||
      closed.includes(target.status as any)
    ) {
      throw new Error("Cannot merge closed orders");
    }

    if (source.source !== "POS" || target.source !== "POS") {
      throw new Error("External orders cannot be merged");
    }

    // if (target.orderType !== "DINE_IN") {
    //   throw new Error("Merge target must be DINE_IN");
    // }

    if (source.orderType === "DELIVERY") {
      throw new Error("Delivery orders cannot be merged");
    }

    const paymentExists = await tx.payment.findFirst({
      where: {
        bill: {
          orderId: { in: [source.id, target.id] },
        },
      },
      select: { id: true },
    });

    if (paymentExists) {
      throw new Error("Cannot merge order with existing payments");
    }

    const sourceItems = await tx.orderItem.findMany({
      where: { orderId: source.id },
      select: {
        id: true,
        menuItemId: true,
        qty: true,
        price: true,
        isParcelOrigin: true,
        priceSource: true
      }
    });

    const targetItems = await tx.orderItem.findMany({
      where: { orderId: target.id },
    });

    function itemKey(i: any) {
      return [
        i.menuItemId,
        i.price,
        i.isParcelOrigin ? 1 : 0,
        i.priceSource ?? "NORMAL"
      ].join("|");
    }

    const targetMap = new Map<string, any>();
    targetItems.forEach((i) => targetMap.set(itemKey(i), i));

    const sameContext =
      source.orderType === target.orderType &&
      source.tableNo === target.tableNo;

    const moveItems: string[] = [];
    const deleteItems: string[] = [];
    const qtyUpdates: { id: string; qty: number }[] = [];

    for (const sItem of sourceItems) {
      const existingTargetItem = targetMap.get(itemKey(sItem));

      if (existingTargetItem && sameContext) {
        qtyUpdates.push({
          id: existingTargetItem.id,
          qty: existingTargetItem.qty + sItem.qty,
        });

        await tx.kitchenItem.updateMany({
          where: { orderItemId: sItem.id },
          data: { orderItemId: existingTargetItem.id },
        });

        deleteItems.push(sItem.id);
      } else {
        moveItems.push(sItem.id);
      }
    }

    for (const q of qtyUpdates) {
      await tx.orderItem.update({
        where: { id: q.id },
        data: { qty: q.qty },
      });
    }

    if (moveItems.length > 0) {
      await tx.orderItem.updateMany({
        where: { id: { in: moveItems } },
        data: { orderId: target.id },
      });
    }

    if (deleteItems.length > 0) {
      await tx.orderItem.deleteMany({
        where: { id: { in: deleteItems } },
      });
    }

    const sourceBill = await tx.bill.findFirst({
      where: { orderId: source.id, status: "UNPAID" },
      include: { addons: true },
    });

    const targetBill = await tx.bill.findFirst({
      where: { orderId: target.id, status: "UNPAID" },
      include: { addons: true },
    });

    let mergedAddons: { typeId: string; quantity: number; amount: number }[] =
      [];

    if (sourceBill) {
      mergedAddons.push(
        ...sourceBill.addons.map((a) => ({
          typeId: a.typeId,
          quantity: a.quantity,
          amount: a.amount,
        }))
      );
      await cancelBillForMerge(tx, sourceBill.id);
    }

    if (targetBill) {
      mergedAddons.push(
        ...targetBill.addons.map((a) => ({
          typeId: a.typeId,
          quantity: a.quantity,
          amount: a.amount,
        }))
      );
      await cancelBillForMerge(tx, targetBill.id);
    }

    const newBill = await tx.bill.create({
      data: {
        orderId: target.id,
        subtotal: 0,
        parcelCharge: 0,
        serviceCharge: 0,
        gstRate: 0,
        gstAmount: 0,
        total: 0,
        status: "UNPAID",
      },
    });

    await tx.order.update({
      where: { id: target.id },
      data: { status: ORDER_STATUS.BILLING },
    });

    for (const addon of mergedAddons) {
      const existing = await tx.billAddon.findFirst({
        where: {
          billId: newBill.id,
          typeId: addon.typeId,
          amount: addon.amount,
        },
      });

      if (existing) {
        await tx.billAddon.update({
          where: { id: existing.id },
          data: { quantity: { increment: addon.quantity } },
        });
      } else {
        await tx.billAddon.create({
          data: {
            billId: newBill.id,
            typeId: addon.typeId,
            quantity: addon.quantity,
            amount: addon.amount,
          },
        });
      }
    }

    await recalculateBillTx(tx, newBill.id);

    await tx.order.update({
      where: { id: source.id },
      data: { status: ORDER_STATUS.MERGED },
    });

    if (source.orderType === "DINE_IN" && source.tableNo) {
      await tx.table.updateMany({
        where: { name: source.tableNo, status: { not: "MAINTENANCE" } },
        data: { status: "FREE" },
      });
    }

    await tx.orderMerge.create({
      data: {
        sourceOrderId: source.id,
        targetOrderId: target.id,
      },
    });

    await tx.kitchenTicket.updateMany({
      where: { orderId: source.id },
      data: { orderId: target.id },
    });

    await tx.kitchenTicket.updateMany({
      where: { orderId: target.id },
      data: { isCapNotified: false },
    });

    const tickets = await tx.kitchenTicket.findMany({
      where: { orderId: target.id },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });

    for (let i = 0; i < tickets.length; i++) {
      await tx.kitchenTicket.update({
        where: { id: tickets[i].id },
        data: { seq: i + 1 },
      });
    }

    return { mergedInto: target.id };
  });
}