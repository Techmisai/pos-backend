import { prisma } from "../../src/db/prisma";

export async function seedTables() {
  console.log("🌱 Seeding table categories...");

  const categoryNames = ["A/C", "BALCONY", "REGULAR", "SIDEWALK"];

  for (const name of categoryNames) {
    await prisma.tableCategory.upsert({
      where: { name },
      update: {},
      create: {
        name,
        isActive: true,
      },
    });
  }

  const categories = await prisma.tableCategory.findMany();
  const categoryMap = Object.fromEntries(
    categories.map((c) => [c.name, c.id])
  );

  console.log("🌱 Seeding tables...");

  await prisma.table.createMany({
    data: [
      // ================= REGULAR =================
      {
        name: "R1",
        capacity: 4,
        status: "FREE",
        isActive: true,
        isPremium: false,
        categoryId: categoryMap["REGULAR"],
      },
      {
        name: "R2",
        capacity: 4,
        status: "FREE",
        isActive: true,
        isPremium: false,
        categoryId: categoryMap["REGULAR"],
      },
      {
        name: "R3",
        capacity: 6,
        status: "FREE",
        isActive: true,
        isPremium: false,
        categoryId: categoryMap["REGULAR"],
      },
      {
        name: "R4",
        capacity: 2,
        status: "FREE",
        isActive: true,
        isPremium: false,
        categoryId: categoryMap["REGULAR"],
      },

      // ================= A/C =================
      {
        name: "AC1",
        capacity: 4,
        status: "FREE",
        isActive: true,
        isPremium: true,
        categoryId: categoryMap["A/C"],
      },
      {
        name: "AC2",
        capacity: 4,
        status: "FREE",
        isActive: true,
        isPremium: true,
        categoryId: categoryMap["A/C"],
      },
      {
        name: "AC3",
        capacity: 6,
        status: "FREE",
        isActive: true,
        isPremium: true,
        categoryId: categoryMap["A/C"],
      },
      {
        name: "AC4",
        capacity: 2,
        status: "FREE",
        isActive: true,
        isPremium: false,
        categoryId: categoryMap["A/C"],
      },

      // ================= BALCONY =================
      {
        name: "B1",
        capacity: 4,
        status: "FREE",
        isActive: true,
        isPremium: true,
        categoryId: categoryMap["BALCONY"],
      },
      {
        name: "B2",
        capacity: 4,
        status: "FREE",
        isActive: true,
        isPremium: false,
        categoryId: categoryMap["BALCONY"],
      },
      {
        name: "B3",
        capacity: 6,
        status: "FREE",
        isActive: true,
        isPremium: true,
        categoryId: categoryMap["BALCONY"],
      },
      {
        name: "B4",
        capacity: 2,
        status: "FREE",
        isActive: true,
        isPremium: false,
        categoryId: categoryMap["BALCONY"],
      },

      // ================= SIDEWALK =================
      {
        name: "S1",
        capacity: 4,
        status: "FREE",
        isActive: true,
        isPremium: false,
        categoryId: categoryMap["SIDEWALK"],
      },
      {
        name: "S2",
        capacity: 4,
        status: "FREE",
        isActive: true,
        isPremium: false,
        categoryId: categoryMap["SIDEWALK"],
      },
      {
        name: "S3",
        capacity: 6,
        status: "FREE",
        isActive: true,
        isPremium: false,
        categoryId: categoryMap["SIDEWALK"],
      },
      {
        name: "S4",
        capacity: 2,
        status: "FREE",
        isActive: true,
        isPremium: false,
        categoryId: categoryMap["SIDEWALK"],
      },
    ],
    skipDuplicates: true,
  });

  console.log("✅ Tables seeded successfully");
}