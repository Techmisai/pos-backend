import { prisma } from "../db/prisma";

type OutboxInput = {
  entityType: string;
  entityId: string;
  action: string;
  payload: any;
};

export async function pushOutbox(input: OutboxInput) {
  await prisma.syncOutbox.create({
    data: {
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      payload: input.payload,
      status: "PENDING",
    },
  });
}