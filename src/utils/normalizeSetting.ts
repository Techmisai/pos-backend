import { JsonValue } from "@prisma/client/runtime/library";
import { SettingKey } from "../services/settings.default";

export function normalizeSetting(
  key: SettingKey,
  value: any
): JsonValue {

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
      afterHours: Number(value.afterHours) || 10,
    };
  }

  if (key === "standardParcel") {
    return {
      enabled: !!value.enabled,
      percent: Number(value.percent ?? 0),
      minimum: Number(value.minimum ?? 0),
    };
  }

  if (key === "standardServiceCharge") {
    return {
      enabled: !!value.enabled,
      percent: Number(value.percent ?? 0),
      minimum: Number(value.minimum ?? 0),
    };
  }

  return value;
}