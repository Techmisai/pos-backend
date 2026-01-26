import { prisma } from "../db/prisma";
import { Prisma } from "@prisma/client";

type JsonValue = Prisma.InputJsonValue;

export async function isKitchenEnabled() {
  const kitchen = await getSetting("kitchen", { enabled: true });
  return kitchen.enabled;
}

export async function getSetting<T extends JsonValue>(
  key: string,
  defaultValue: T
): Promise<T> {
  const existing = await prisma.setting.findUnique({
    where: { key },
  });

  if (existing) {
    return existing.value as T;
  }

  const created = await prisma.setting.create({
    data: {
      key,
      value: defaultValue,
    },
  });

  return created.value as T;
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