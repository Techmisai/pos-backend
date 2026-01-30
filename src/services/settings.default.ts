export const SETTINGS_DEFAULTS = {
  gst: {
    enabled: false,
    rate: 0,
    rounding: "ROUND" as "ROUND" | "FLOOR" | "CEIL",
    priceIncludesTax: false,
  },

  system: {
    kitchenEnabled: true,
    syncEnabled: true,
    posLocked: false,
    lockReason: null as string | null,
  },

  autoCancel: {
    afterHours: 48,
  },

  autoSession: {
    enabled: false,
  },

  receipt: {
    restaurantName: "Hotel",
    gstin: "33AAAAA0000A1Z5",
    header: "Welcome",
    footer: "Thank you!",
    showGstBreakup: true,
  },
} as const;

export type SettingKey = keyof typeof SETTINGS_DEFAULTS;