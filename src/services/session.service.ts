import { prisma } from "../db/prisma";
import { isNowInRange } from "../utils/sessionTime";
import { getSetting } from "./settings.service";

export async function isAutoSessionEnabled() {
  const autoSession = await getSetting("autoSession", { enabled: false });
  return autoSession.enabled;
}

export async function autoSwitchSession() {
  if (!(await isAutoSessionEnabled())) {
    return;
  }

  const sessions = await prisma.session.findMany({
    where: { isDeleted: false },
    orderBy: { createdAt: "asc" },
  });

  let activeSessionId: string | null = null;
  let matchedSessionName: string | null = null;

  for (const s of sessions) {
    if (isNowInRange(s.startTime, s.endTime)) {
      activeSessionId = s.id;
      matchedSessionName = s.name;
      break;
    }
  }

  if (!activeSessionId) {
    return;
  }

  const currentActive = await prisma.session.findFirst({
    where: { isActive: true },
  });

  if (currentActive?.id === activeSessionId) {
    return;
  }

  await prisma.session.updateMany({
    where: { isActive: true },
    data: { isActive: false },
  });

  await prisma.session.update({
    where: { id: activeSessionId },
    data: { isActive: true },
  });
}