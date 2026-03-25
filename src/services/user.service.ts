import { prisma } from "../db/prisma";
import { UserRole } from "../constants";
import { encrypt, decrypt } from "../utils/crypto";
import { pushOutbox } from "../sync/outbox";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";

export async function createUser(input: {
  name: string;
  password: string;
  role: UserRole;
}) {
  if (!input.name?.trim()) {
    throw new Error("Username required");
  }

  if (!input.password || input.password.length < 4) {
    throw new Error("Password must be at least 4 characters");
  }

  const lastUser = await prisma.user.findFirst({
    where: { role: input.role },
    orderBy: { sequence: "desc" },
    select: { sequence: true },
  });

  const sequence = (lastUser?.sequence ?? 0) + 1;

  const user = await prisma.user.create({
    data: {
      name: input.name.trim(),
      password: encrypt(input.password),
      role: input.role,
      sequence,
    },
  });

  await prisma.auditLog.create({
    data: {
      action: "CREATE_USER",
      entityId: user.id,
      reason: `User created: ${user.name} (${user.role})`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "USER",
    entityId: user.id,
    action: "CREATE",
    payload: user,
  });

  return user;
}

export async function loginUser(input: {
  name: string;
  password: string;
}) {
  const user = await prisma.user.findFirst({
    where: {
      name: input.name,
      isActive: true,
      isDeleted: false,
    },
  });

  if (!user) {
    throw new Error("Invalid username or password");
  }

  const stored = decrypt(user.password);

  if (stored !== input.password) {
    throw new Error("Invalid username or password");
  }

  return {
    id: user.id,
    name: user.name,
    role: user.role,
  };
}

export async function listUsers() {
  const users = await prisma.user.findMany({
    where: { isDeleted: false },
    orderBy: { createdAt: "asc" },
  });

  return users.map(u => ({
    ...u,
    password: decrypt(u.password),
  }));
}

export async function setUserActive(
  userId: string,
  isActive: boolean
) {
  const user = await prisma.user.update({
    where: { id: userId },
    data: { isActive },
  });

  await prisma.auditLog.create({
    data: {
      action: isActive ? "ENABLE_USER" : "DISABLE_USER",
      entityId: user.id,
      reason: isActive
        ? `User enabled: ${user.name}`
        : `User disabled: ${user.name}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "USER",
    entityId: user.id,
    action: isActive ? "ENABLE" : "DISABLE",
    payload: user,
  });

  return user;
}

export async function updateUser(
  userId: string,
  input: {
    password?: string;
    role?: UserRole;
  }
) {
  const user = await prisma.user.update({
    where: { id: userId },
    data: {
      ...(input.password && {
        password: encrypt(input.password),
      }),
      ...(input.role && { role: input.role }),
    },
  });

  await prisma.auditLog.create({
    data: {
      action: "UPDATE_USER",
      entityId: user.id,
      reason: `User updated: ${user.name}${
        input.role ? ` | role=${input.role}` : ""
      }${input.password ? " | password changed" : ""}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "USER",
    entityId: user.id,
    action: "UPDATE",
    payload: user,
  });

  return user;
}

export async function deleteUser(userId: string) {
  const user = await prisma.user.update({
    where: { id: userId },
    data: {
      isDeleted: true,
      isActive: false,
    },
  });

  await prisma.auditLog.create({
    data: {
      action: "DELETE_USER",
      entityId: user.id,
      reason: `User deleted: ${user.name}`,
      performedByUserId: getCurrentUserId(),
    },
  });

  await pushOutbox({
    entityType: "USER",
    entityId: user.id,
    action: "DELETE",
    payload: user,
  });

  return user;
}