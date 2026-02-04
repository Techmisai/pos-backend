import { JsonValue } from "@prisma/client/runtime/library";

export function normalizeSetting(key: string, value: any): JsonValue {
  if (key === "system") {
    return {
      kitchenEnabled: !!value.kitchenEnabled,
      syncEnabled: !!value.syncEnabled,
      posLocked: !!value.posLocked,
      lockReason: value.posLocked
        ? value.lockReason ?? "Locked by admin"
        : null,
    };
  }

  if (key === "gst") {
    return {
      enabled: !!value.enabled,
      rate: Number(value.rate ?? 0),
      rounding: ["ROUND", "FLOOR", "CEIL"].includes(value.rounding)
        ? value.rounding
        : "ROUND",
      priceIncludesTax: !!value.priceIncludesTax,
    };
  }

  if (key === "autoCancel") {
    return {
      afterHours: Number(value.afterHours) || 48,
    };
  }

  return value;
}