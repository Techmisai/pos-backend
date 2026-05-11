import { Router } from "express";
import { prisma } from "../db/prisma";
import { isAutoSessionEnabled } from "../services/session.service";
import { hasSessionConflict } from "../utils/sessionTime";
import { getCurrentUserId } from "../middlewares/requestContext.middleware";
import { pushOutbox } from "../sync/outbox";

const router = Router();

router.get("/current", async (_req, res) => {
  const session = await prisma.session.findFirst({ where: { isActive: true, isDeleted: false } });
  res.json(session);
});

router.get("/all", async (_req, res) => {
  const sessions = await prisma.session.findMany({ where: { isDeleted: false }, orderBy: { createdAt: "asc" } });
  res.json(sessions);
});

router.get("/", async (_req, res) => {
  const sessions = await prisma.session.findMany({ where: { isDeleted: false }, orderBy: { createdAt: "asc" } });
  res.json(sessions);
});

router.post("/", async (req, res) => {
  const { name, startTime, endTime } = req.body;

  if (await isAutoSessionEnabled()) {
    return res.status(403).json({ error: "Auto session is enabled, Please disable it to create/edit manual sessions" });
  }

  if (!name || !name.trim()) return res.status(400).json({ error: "Session name required" });
  if ((startTime && !/^\d{2}:\d{2}$/.test(startTime)) || (endTime && !/^\d{2}:\d{2}$/.test(endTime))) {
    return res.status(400).json({ error: "Invalid time format (HH:mm required)" });
  }
  if (startTime && endTime && startTime === endTime) {
    return res.status(400).json({ error: "Start time and end time cannot be same" });
  }

  if (startTime && endTime) {
    const conflict = await hasSessionConflict(null, startTime, endTime);
    if (conflict) {
      return res.status(400).json({ error: `Session timing conflicts with "${conflict.name}" (${conflict.startTime} - ${conflict.endTime})` });
    }
  }

  try {
    const session = await prisma.session.create({
      data: { name: name.trim(), ...(startTime && { startTime }), ...(endTime && { endTime }) },
    });

    await prisma.auditLog.create({ data: { action: "CREATE_SESSION", entityId: session.id, reason: `Session created: ${session.name}`, performedByUserId: getCurrentUserId() } });
    await pushOutbox({ entityType: "SESSION", entityId: session.id, action: "CREATE", payload: session });

    res.json(session);
  } catch (err: any) {
    if (err.code === "P2002") return res.status(409).json({ error: "Session already exists" });
    res.status(500).json({ error: "Failed to create session" });
  }
});

router.patch("/:id", async (req, res) => {
  const { id } = req.params;
  const { name, startTime, endTime } = req.body;

  if (await isAutoSessionEnabled()) {
    return res.status(403).json({ error: "Auto session is enabled, Please disable it to create/edit manual sessions" });
  }

  const existing = await prisma.session.findUnique({ where: { id } });
  if (!existing || existing.isDeleted) return res.status(404).json({ error: "Session not found" });
  if (existing.isActive) return res.status(400).json({ error: "Cannot edit active session" });
  if (name !== undefined && !name.trim()) return res.status(400).json({ error: "Session name required" });
  if ((startTime !== undefined && !/^\d{2}:\d{2}$/.test(startTime)) || (endTime !== undefined && !/^\d{2}:\d{2}$/.test(endTime))) {
    return res.status(400).json({ error: "Invalid time format (HH:mm required)" });
  }
  if (startTime !== undefined && endTime !== undefined && startTime === endTime) {
    return res.status(400).json({ error: "Start time and end time cannot be same" });
  }

  if (startTime !== undefined && endTime !== undefined) {
    const conflict = await hasSessionConflict(id, startTime, endTime);
    if (conflict) {
      return res.status(400).json({ error: `Session timing conflicts with "${conflict.name}" (${conflict.startTime} - ${conflict.endTime})` });
    }
  }

  const session = await prisma.session.update({
    where: { id },
    data: { ...(name !== undefined && { name: name.trim() }), ...(startTime !== undefined && { startTime }), ...(endTime !== undefined && { endTime }) },
  });

  await prisma.auditLog.create({ data: { action: "UPDATE_SESSION", entityId: session.id, reason: `Session updated: ${session.name}`, performedByUserId: getCurrentUserId() } });
  await pushOutbox({ entityType: "SESSION", entityId: session.id, action: "UPDATE", payload: session });

  res.json(session);
});

router.delete("/:id", async (req, res) => {
  const { id } = req.params;

  const session = await prisma.session.findUnique({ where: { id } });
  if (!session || session.isDeleted) return res.status(404).json({ error: "Session not found" });
  if (session.isActive) return res.status(400).json({ error: "Cannot delete active session" });

  const deleted = await prisma.session.update({ where: { id }, data: { isDeleted: true } });

  await prisma.auditLog.create({ data: { action: "DELETE_SESSION", entityId: deleted.id, reason: `Session deleted: ${deleted.name}`, performedByUserId: getCurrentUserId() } });
  await pushOutbox({ entityType: "SESSION", entityId: deleted.id, action: "DELETE", payload: deleted });

  res.json({ message: "Session deleted (soft)", session: deleted });
});

router.post("/switch", async (req, res) => {
  const { name } = req.body;

  if (!name || !name.trim()) return res.status(400).json({ error: "Session name required" });

  const existing = await prisma.session.findUnique({ where: { name: name.trim() } });
  if (existing?.isDeleted) return res.status(400).json({ error: "Cannot activate deleted session" });

  await prisma.session.updateMany({ where: { isActive: true }, data: { isActive: false } });

  const session = await prisma.session.upsert({
    where: { name: name.trim() },
    update: { isActive: true },
    create: { name: name.trim(), isActive: true },
  });

  await prisma.auditLog.create({ data: { action: "SWITCH_SESSION", entityId: session.id, reason: `Session activated: ${session.name}`, performedByUserId: getCurrentUserId() } });
  await pushOutbox({ entityType: "SESSION", entityId: session.id, action: "ACTIVATE", payload: session });

  res.json(session);
});

router.post("/deactivate-all", async (_req, res) => {
  const result = await prisma.session.updateMany({ where: { isActive: true }, data: { isActive: false } });

  await prisma.auditLog.create({ data: { action: "DEACTIVATE_ALL_SESSIONS", entityId: "ALL", reason: `All sessions deactivated (${result.count})`, performedByUserId: getCurrentUserId() } });
  await pushOutbox({ entityType: "SESSION", entityId: "ALL", action: "DEACTIVATE_ALL", payload: { count: result.count } });

  res.json({ message: "All sessions deactivated", deactivatedCount: result.count });
});

export default router;