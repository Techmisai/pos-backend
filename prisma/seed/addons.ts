import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const ADDONS = [
  { name: "Parcel Box", amount: 10 },
  { name: "Extra Chutney", amount: 10 },
  { name: "Extra Sambar", amount: 15 },
  { name: "Salna", amount: 20 },
  { name: "Raitha", amount: 15 },
  { name: "Extra Gravy", amount: 25 },
  { name: "Ghee", amount: 20 },
  { name: "Butter", amount: 25 },
  { name: "Chicken Salna", amount: 40 },
  { name: "Carry Bag", amount: 5 },
];

export async function seedAddons() {
  let order = 1;

  for (const addon of ADDONS) {
    const exists = await prisma.addonType.findFirst({
      where: { name: addon.name },
    });

    if (!exists) {
      await prisma.addonType.create({
        data: {
          name: addon.name,
          amount: addon.amount,
          sortOrder: order++,
          isActive: true,
        },
      });
    }
  }
  console.log("✅ Default addons created");
}