import { prisma } from "../db/prisma";
import { Prisma } from "@prisma/client";

type JsonValue = Prisma.InputJsonValue;

/* ───────── HELPERS ───────── */

export async function isKitchenEnabled() {
  const kitchen = await getSetting("kitchen", {
    enabled: true,
  });
  return kitchen.enabled;
}

/* ───────── CORE SETTINGS API ───────── */

export async function getSetting<T extends JsonValue>(
  key: string,
  defaultValue: T
): Promise<T> {
  const setting = await prisma.setting.upsert({
    where: { key },
    update: {},
    create: {
      key,
      value: defaultValue,
    },
  });

  return setting.value as T;
}

export async function updateSetting(
  key: string,
  value: JsonValue
) {
  return prisma.setting.upsert({
    where: { key },
    update: { value },
    create: { key, value },
  });
}

export async function getAllSettings() {
  return prisma.setting.findMany({
    orderBy: { key: "asc" },
  });
}