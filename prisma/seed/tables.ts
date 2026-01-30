import { prisma } from "../../src/db/prisma";

export async function seedTables() {
  await prisma.table.createMany({
    data: [
      { name: "T1", capacity: 4, status: "FREE", isActive: true },
      { name: "T2", capacity: 4, status: "FREE", isActive: true },
      { name: "T3", capacity: 6, status: "FREE", isActive: true },
      { name: "T4", capacity: 2, status: "FREE", isActive: true },
    ],
    skipDuplicates: true,
  });

  console.log("✅ Tables seeded");
}