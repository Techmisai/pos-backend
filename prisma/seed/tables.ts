import { prisma } from "../../src/db/prisma";

export async function seedTables() {
  console.log("🌱 Seeding table categories...");

  const regular = await prisma.tableCategory.upsert({
    where: { name: "Regular" },
    update: {},
    create: {
      name: "Regular",
      isActive: true,
    },
  });

  const ac = await prisma.tableCategory.upsert({
    where: { name: "A/C" },
    update: {},
    create: {
      name: "A/C",
      isActive: true,
    },
  });

  console.log("🌱 Seeding tables...");

  await prisma.table.createMany({
    data: [
      {
        name: "T1",
        capacity: 4,
        status: "FREE",
        isActive: true,
        isPremium: false,
        categoryId: regular.id,
      },
      {
        name: "T2",
        capacity: 4,
        status: "FREE",
        isActive: true,
        isPremium: false,
        categoryId: regular.id,
      },
      {
        name: "T3",
        capacity: 6,
        status: "FREE",
        isActive: true,
        isPremium: true,
        categoryId: ac.id,
      },
      {
        name: "T4",
        capacity: 2,
        status: "FREE",
        isActive: true,
        isPremium: false,
        categoryId: ac.id,
      },
    ],
    skipDuplicates: true,
  });

  console.log("✅ Tables seeded successfully");
}