export const SETTINGS_DEFAULTS = {
  gst: {
    enabled: false,
    rate: 0,
    rounding: "ROUND" as "ROUND" | "FLOOR" | "CEIL",
    priceIncludesTax: false,
  },

  system: {
    kitchenEnabled: true,
    syncEnabled: false,
    posLocked: false,
    lockReason: null as string | null,
  },

  autoCancel: {
    afterHours: 10,
  },

  autoSession: {
    enabled: false,
  },

  receipt: {
    restaurantName: "Hotel",
    gstin: "",
    header: "RECEIPT",
    footer: "Thank you!",
    showGstBreakup: true,
  },

  sync: {
    enabled: false,
  },

  standardParcel: {
    enabled: false,
    percent: 5,
    minimum: 10,
  },

  standardServiceCharge: {
    enabled: false,
    percent: 5,
    minimum: 25,
  },

  qoType: 2,
  classicUi: true,
  parcelPriceInclusive: true,
  premiumPriceInclusive: true,
  selfServicePriceInclusive: true,
} as const;

export type SettingKey = keyof typeof SETTINGS_DEFAULTS;