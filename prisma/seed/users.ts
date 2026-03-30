import { prisma } from "../../src/db/prisma";
import { encrypt } from "../../src/utils/crypto";

export async function seedUsers() {
  const username = "Cashier";
  const password = "1234";

  const existing = await prisma.user.findFirst({
    where: {
      name: username,
      isDeleted: false,
    },
  });

  if (existing) {
    console.log("ℹ️  Cashier user already exists, skipping seed");
    return;
  }

  await prisma.user.create({
    data: {
      sequence: 1,
      name: username,
      password: encrypt(password),
      role: "cashier_manager",
      isActive: true,
      isDeleted: false,
    },
  });

  console.log("✅ Default cashier user created");
}