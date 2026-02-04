import { prisma } from "../db/prisma";
import { Prisma } from "@prisma/client";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";
import { pushOutbox } from "../sync/outbox";
import { normalizeSetting } from "../utils/normalizeSetting";
import { SettingKey, SETTINGS_DEFAULTS } from "./settings.default";

type JsonValue = Prisma.InputJsonValue;

export type SystemSetting = typeof SETTINGS_DEFAULTS.system;
export type GstSetting = typeof SETTINGS_DEFAULTS.gst;
export type ReceiptSetting = typeof SETTINGS_DEFAULTS.receipt;

/* ─────────────────────────────────────────────
   READ
───────────────────────────────────────────── */

export async function getSetting<T extends JsonValue>(
  key: SettingKey,
  defaultValue: T
): Promise<T> {
  const setting = await prisma.setting.upsert({
    where: { key },
    update: {},
    create: { key, value: defaultValue },
  });

  const normalized = normalizeSetting(key, setting.value);

  if (JSON.stringify(setting.value) !== JSON.stringify(normalized)) {
    await prisma.setting.update({
      where: { key },
      data: {
        value: normalized as Prisma.InputJsonValue,
      },
    });
  }

  return normalized as T;
}

/* ─────────────────────────────────────────────
   WRITE
───────────────────────────────────────────── */

export async function updateSetting(
  key: SettingKey,
  value: JsonValue
) {
  const normalized = normalizeSetting(key, value);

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
    payload: { key, value: normalized },
  });

  return prisma.setting.upsert({
    where: { key },
    update: {
      value: normalized as Prisma.InputJsonValue,
    },
    create: {
      key,
      value: normalized as Prisma.InputJsonValue,
    },
  });
}

/* ─────────────────────────────────────────────
   HELPERS
───────────────────────────────────────────── */

export async function getSystemSetting(): Promise<SystemSetting> {
  return getSetting("system", SETTINGS_DEFAULTS.system);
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

export async function getAllSettings() {
  const list = await prisma.setting.findMany({
    orderBy: { key: "asc" },
  });

  return list.map((s) => ({
    key: s.key,
    value: normalizeSetting(s.key as SettingKey, s.value),
  }));
}