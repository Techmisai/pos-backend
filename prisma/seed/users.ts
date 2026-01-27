import { prisma } from "../../src/db/prisma";
import { USER_ROLES } from "../../src/constants";

export async function seedUsers() {
  await prisma.user.createMany({
    data: [
      {
        name: "Cashier / Manager",
        role: USER_ROLES.CASHIER_MANAGER,
      },
      {
        name: "Owner",
        role: USER_ROLES.OWNER,
      },
    ],
    skipDuplicates: true,
  });

  console.log("✅ Users seeded");
}

seedUsers()
  .catch(console.error)
  .finally(() => prisma.$disconnect());