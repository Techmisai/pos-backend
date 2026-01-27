export const SETTINGS_DEFAULTS = {
  gst: {
    enabled: false,
    percentage: 0,
    rounding: "ROUND" as "ROUND" | "FLOOR" | "CEIL",
    priceIncludesTax: false,
  },

  "pos.lock": {
    enabled: false,
    reason: null as string | null,
  },

  sync: {
    enabled: true,
  },

  kitchen: {
    enabled: true,
  },

  autoCancel: {
    hours: 48,
    enabled: true,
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