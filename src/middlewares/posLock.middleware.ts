import { NextFunction, Request, Response } from "express";
import { getSetting } from "../services/settings.service";

const allowedPrefixes = [
  "/health",
  "/dashboard",
  "/reports",
  "/settings",
  "/sync",
  "/swagger",
];

export async function posLockGuard(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const path = req.path;

  if (allowedPrefixes.some(p => path.startsWith(p))) {
    return next();
  }

  const system = await getSetting("system", {
    kitchenEnabled: true,
    syncEnabled: true,
    posLocked: false,
    lockReason: null,
  });

  if (system.posLocked) {
    return res.status(423).json({
      error: "POS is locked by admin",
      reason: system.lockReason,
    });
  }

  next();
}