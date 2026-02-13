import fetch from "node-fetch";
import { createExternalOrder } from "./externalOrder.service";
import { getSetting, getSystemSetting } from "./settings.service";

type ExternalOrderItem = {
  externalItemId: string;
  qty: number;
  price: number;
};

type ExternalOrderPayload = {
  source: "SWIGGY" | "ZOMATO";
  externalOrderId: string;
  items: ExternalOrderItem[];
};

const SERVER_URL = process.env.SYNC_SERVER_URL!;
const SYNC_API_KEY = process.env.SYNC_API_KEY!;

export async function isSyncEnabled(): Promise<boolean> {
  const system = await getSystemSetting();
  return system.syncEnabled;
}

export async function pollExternalOrders(): Promise<void> {
  if (!(await isSyncEnabled())) {
    return;
  }

  try {
    const res = await fetch(
      `${SERVER_URL}/sync/external/orders/pending`,
      {
        method: "GET",
        headers: {
          "x-sync-key": SYNC_API_KEY,
          "x-pos-id": process.env.POS_ID!,
        },
      }
    );

    if (!res.ok) {
      console.log("Server URL:", SERVER_URL);
      console.error("Failed to fetch external orders", res.status);
      return;
    }

    const orders =
      (await res.json()) as ExternalOrderPayload[];

    if (!Array.isArray(orders) || orders.length === 0) {
      return;
    }

    for (const order of orders) {
      try {
        await createExternalOrder(order);
        await fetch(`${SERVER_URL}/sync/external/orders/ack`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-sync-key": SYNC_API_KEY,
            "x-pos-id": process.env.POS_ID!,
          },
          body: JSON.stringify({
            source: order.source,
            externalOrderId: order.externalOrderId,
          }),
        });
      }
      catch (err) {
        console.error(
          "Failed to process external order",
          order.externalOrderId,
          err
        );
      }
    }
  }
  catch (err) {
    console.error("External polling error", err);
  }
}