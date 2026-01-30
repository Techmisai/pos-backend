import { prisma } from "../../src/db/prisma";
import { SESSIONS } from "../../src/constants";

export async function seedMenuItems() {
  await prisma.menuItem.createMany({
    data: [
      {
        name: "Idly",
        price: 40,
        session: SESSIONS.MORNING,
        isEnabled: true,
        isActive: true,
        sessionOverride: false,
      },
      {
        name: "Dosa",
        price: 60,
        session: SESSIONS.MORNING,
        isEnabled: true,
        isActive: true,
        sessionOverride: false,
      },
      {
        name: "Meals",
        price: 120,
        session: SESSIONS.AFTERNOON,
        isEnabled: true,
        isActive: true,
        sessionOverride: false,
      },
      {
        name: "Coffee",
        price: 20,
        session: SESSIONS.MORNING,
        isEnabled: true,
        isActive: true,
        sessionOverride: false,
      },
      {
        name: "Tea",
        price: 15,
        session: SESSIONS.EVENING,
        isEnabled: true,
        isActive: true,
        sessionOverride: false,
      },
    ],
    skipDuplicates: true,
  });

  console.log("✅ Menu items seeded");
}