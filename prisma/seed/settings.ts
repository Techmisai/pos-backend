import { prisma } from "../../src/db/prisma";

export async function seedSettings() {
  const defaults = [
    {
      key: "gst",
      value: {
        enabled: true,
        rate: 5,
        priceIncludesTax: false,
        rounding: "NEAREST",
      },
    },
    {
      key: "system",
      value: {
        kitchenEnabled: true,
        syncEnabled: false,
        posLocked: false,
        lockReason: null,
      },
    },
    {
      key: "autoCancel",
      value: {
        afterHours: 10,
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
        restaurantName: "Hotel Restaurant",
        gstin: "33AAAAA0000A1Z5",
        header: "WELCOME",
        footer: "Thank you! Visit again",
        showGstBreakup: true,
      },
    },
    {
      key: "sync",
      value: {
        enabled: false,
      },
    },
    {
      key: "qoType",
      value: 2,
    },
    {
      key: "classicUi",
      value: true,
    },
    {
      key: "parcelPriceInclusive",
      value: true,
    },
    {
      key: "premiumPriceInclusive",
      value: true,
    },
    {
      key: "selfServicePriceInclusive",
      value: true,
    },
  ];

  for (const s of defaults) {
    await prisma.setting.upsert({
      where: { key: s.key },
      update: { value: s.value },
      create: s,
    });
  }

  console.log("✅ Settings seeded");
}