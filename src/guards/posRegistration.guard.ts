import { Request, Response, NextFunction } from "express";
import { getDeviceConfig } from "../config/deviceConfig";

export function requireRegisteredPOS(req: Request, res: Response, next: NextFunction) {
  const config = getDeviceConfig();

  if (config.posId === "UNREGISTERED") {
    return res.status(403).json({
      error: "POS_NOT_REGISTERED",
      message: "This machine is not activated. Please contact administrator."
    });
  }

  next();
}