import { prisma } from "../db/prisma";

export function isNowInRange(start: string, end: string) {
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);

  const startMinutes = sh * 60 + sm;
  const endMinutes = eh * 60 + em;

  if (start === "00:00" && end === "00:00") return false;

  if (startMinutes < endMinutes) {
    return nowMinutes >= startMinutes && nowMinutes < endMinutes;
  }

  return nowMinutes >= startMinutes || nowMinutes < endMinutes;
}

function toMinutes(time: string) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

function getRanges(start: string, end: string): [number, number][] {
  const s = toMinutes(start);
  const e = toMinutes(end);

  if (s < e) {
    return [[s, e]];
  }

  return [
    [s, 1440],
    [0, e],
  ];
}

function rangesOverlap(
  a: [number, number],
  b: [number, number]
) {
  return a[0] < b[1] && b[0] < a[1];
}

export async function hasSessionConflict(
  sessionId: string | null,
  startTime: string,
  endTime: string
) {
  const sessions = await prisma.session.findMany({
    where: {
      isDeleted: false,
      ...(sessionId && { id: { not: sessionId } }),
    },
  });

  const newRanges = getRanges(startTime, endTime);

  for (const s of sessions) {
    if (s.startTime === "00:00" && s.endTime === "00:00") {
      continue;
    }

    const existingRanges = getRanges(
      s.startTime,
      s.endTime
    );

    for (const nr of newRanges) {
      for (const er of existingRanges) {
        if (rangesOverlap(nr, er)) {
          return s;
        }
      }
    }
  }

  return null;
}