import { prisma } from "../../src/db/prisma";
import { SESSIONS } from "../../src/constants";

export async function seedSessions() {
  await prisma.session.createMany({
    data: [
      { name: SESSIONS.MORNING, isActive: true },
      { name: SESSIONS.AFTERNOON },
      { name: SESSIONS.EVENING },
    ],
    skipDuplicates: true,
  });

  console.log("✅ Sessions seeded");
}

seedSessions()
  .catch(console.error)
  .finally(() => prisma.$disconnect());