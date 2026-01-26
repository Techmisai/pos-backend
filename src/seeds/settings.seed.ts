import { prisma } from "../db/prisma";

export async function seedSettings() {
  const defaults = [
    {
      key: "gst",
      value: {
        enabled: false,
        percentage: 0,
        priceIncludesTax: false,
      },
    },
    {
      key: "system",
      value: {
        kitchenEnabled: true,
        syncEnabled: true,
        posLocked: false,
      },
    },
    {
      key: "autoCancel",
      value: {
        enabled: true,
        afterHours: 48,
      },
    },
    {
      key: "receipt",
      value: {
        restaurantName: "Hotel",
        gstin: "33AAAAA0000A1Z5",
        header: "Welcome",
        footer: "Thank you!",
        showGstBreakup: true,
      },
    },
  ];

  for (const s of defaults) {
    await prisma.setting.upsert({
      where: { key: s.key },
      update: {},
      create: s,
    });
  }
}