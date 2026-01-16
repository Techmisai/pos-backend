import { prisma } from "../db/prisma";
import axios from "axios";

const SERVER_URL = process.env.SYNC_SERVER_URL!;
const POS_ID = process.env.POS_ID!;
const BATCH_SIZE = 50;

export async function runSyncOnce() {
  const events = await prisma.syncOutbox.findMany({
    where: { status: { in: ["PENDING", "FAILED"] } },
    orderBy: { createdAt: "asc" },
    take: BATCH_SIZE,
  });

  if (events.length === 0) return;

  try {
    const res = await axios.post(
        SERVER_URL,
        {
            pos_id: POS_ID,
            events: events.map(e => ({
            outbox_id: e.id,
            entity_type: e.entityType,
            entity_id: e.entityId,
            action: e.action,
            payload: e.payload,
            occurred_at: e.createdAt,
          })),
        },
        {
            headers: {
            "x-sync-key": process.env.SYNC_API_KEY,
            },
        }
    );

    const acked: string[] = res.data.acked_outbox_ids || [];

    await prisma.syncOutbox.updateMany({
      where: { id: { in: acked } },
      data: { status: "SENT", sentAt: new Date() },
    });
  }
  catch (err: any) {
    await prisma.syncOutbox.updateMany({
        where: { id: { in: events.map(e => e.id) } },
        data: {
        status: "FAILED",
        retryCount: { increment: 1 },
        lastError: err?.message ?? "sync error",
        },
    });
  }
}