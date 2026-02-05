import { prisma } from "../../src/db/prisma";
import { SESSIONS } from "../../src/constants";

export async function seedMenuItems() {
  await prisma.menuItem.createMany({
    data: [
      {
        serialNo: 1,
        name: "Idly",
        price: 40,
        session: SESSIONS.BREAKFAST,
        isEnabled: true,
        isActive: true,
        sessionOverride: false,
      },
      {
        serialNo: 2,
        name: "Dosa",
        price: 60,
        session: SESSIONS.BREAKFAST,
        isEnabled: true,
        isActive: true,
        sessionOverride: false,
      },
      {
        serialNo: 3,
        name: "Meals",
        price: 120,
        session: SESSIONS.LUNCH,
        isEnabled: true,
        isActive: true,
        sessionOverride: false,
      },
      {
        serialNo: 4,
        name: "Coffee",
        price: 20,
        session: SESSIONS.LUNCH,
        isEnabled: true,
        isActive: true,
        sessionOverride: false,
      },
      {
        serialNo: 5,
        name: "Tea",
        price: 15,
        session: SESSIONS.DINNER,
        isEnabled: true,
        isActive: true,
        sessionOverride: false,
      },
    ],
    skipDuplicates: true,
  });

  console.log("✅ Menu items seeded");
}