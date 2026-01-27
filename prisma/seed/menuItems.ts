import { prisma } from "../../src/db/prisma";
import { SESSIONS } from "../../src/constants";

export async function seedMenuItems() {
  await prisma.menuItem.createMany({
    data: [
      { name: "Idly", price: 40, session: SESSIONS.MORNING },
      { name: "Dosa", price: 60, session: SESSIONS.MORNING },
      { name: "Meals", price: 120, session: SESSIONS.AFTERNOON },
      { name: "Coffee", price: 20, session: SESSIONS.MORNING },
      { name: "Tea", price: 15, session: SESSIONS.EVENING },
    ],
    skipDuplicates: true,
  });

  console.log("✅ Menu items seeded");
}

seedMenuItems()
  .catch(console.error)
  .finally(() => prisma.$disconnect());