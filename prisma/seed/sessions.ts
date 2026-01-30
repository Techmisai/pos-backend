import { prisma } from "../../src/db/prisma";
import { SESSIONS } from "../../src/constants";

export async function seedSessions() {
  await prisma.session.createMany({
    data: [
      {
        name: SESSIONS.MORNING,
        isActive: true,
        startTime: "06:00",
        endTime: "11:30",
      },
      {
        name: SESSIONS.AFTERNOON,
        isActive: false,
        startTime: "12:00",
        endTime: "16:00",
      },
      {
        name: SESSIONS.EVENING,
        isActive: false,
        startTime: "17:00",
        endTime: "22:30",
      },
    ],
    skipDuplicates: true,
  });

  console.log("✅ Sessions seeded");
}