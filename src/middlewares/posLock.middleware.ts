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

  const lock = await getSetting(
    "pos.lock",
    { enabled: false, reason: null }
  );

  // console.log("🔒 POS LOCK CHECK →", req.method, path);
  // console.log("🔒 POS LOCK VALUE →", lock);

  if (lock.enabled) {
    return res.status(423).json({
      error: "POS is locked by admin",
      reason: lock.reason,
    });
  }

  next();
}