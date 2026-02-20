import { PrismaClient } from "@prisma/client";

export async function hasActiveBill(prisma: PrismaClient, orderId: string) {
  const bill = await prisma.bill.findFirst({
    where: {
      orderId,
      status: { in: ["UNPAID", "PAID"] },
    },
    select: { id: true },
  });

  return !!bill;
}