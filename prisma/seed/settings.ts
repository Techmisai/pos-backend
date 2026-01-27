import { prisma } from "../../src/db/prisma";

export async function seedSettings() {
  const defaults = [
    {
      key: "gst",
      value: {
        enabled: true,
        percentage: 5,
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
      key: "autoSession",
      value: {
        enabled: false,
      },
    },
    {
      key: "receipt",
      value: {
        restaurantName: "Hotel restaurant",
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