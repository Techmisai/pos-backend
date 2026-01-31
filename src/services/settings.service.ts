import { prisma } from "../db/prisma";
import { Prisma } from "@prisma/client";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";
import { pushOutbox } from "../sync/outbox";

type JsonValue = Prisma.InputJsonValue;

export type SystemSetting = {
  kitchenEnabled: boolean;
  syncEnabled: boolean;
  posLocked: boolean;
  lockReason: string | null;
};

export async function getSystemSetting(): Promise<SystemSetting> {
  return getSetting<SystemSetting>("system", {
    kitchenEnabled: true,
    syncEnabled: true,
    posLocked: false,
    lockReason: null,
  });
}

export async function isKitchenEnabled(): Promise<boolean> {
  const system = await getSystemSetting();
  return system.kitchenEnabled;
}

export async function isPosLocked(): Promise<{
  locked: boolean;
  reason: string | null;
}> {
  const system = await getSystemSetting();
  return {
    locked: system.posLocked,
    reason: system.lockReason,
  };
}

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
  if (key === "system") {
    const v = value as any;

    value = {
      kitchenEnabled: !!v.kitchenEnabled,
      syncEnabled: !!v.syncEnabled,
      posLocked: !!v.posLocked,
      lockReason: v.posLocked
        ? v.lockReason ?? "Locked by admin"
        : null,
    };
  }

  if (key === "autoCancel") {
    const v = value as any;
    value = {
      afterHours: Number(v.afterHours) || 48,
    };
  }

  await prisma.auditLog.create({
    data: {
      action: "UPDATE_SETTING",
      entityId: key,
      reason: `Setting updated: ${key}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "SETTING",
    entityId: key,
    action: "UPDATE",
    payload: { key, value },
  });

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