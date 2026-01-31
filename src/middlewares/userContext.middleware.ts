import { Request, Response, NextFunction } from "express";
import { prisma } from "../db/prisma";
import { requestContext } from "./requestContext.middleware";

declare global {
  namespace Express {
    interface Request {
      user?: any;
    }
  }
}

export async function attachUser(req: Request, res: Response, next: NextFunction) {
  const userId = req.header("x-user-id");

  if (!userId) {
    req.user = null;
    return next();
  }

  const user = await prisma.user.findFirst({
    where: {
      id: userId,
      isActive: true,
      isDeleted: false,
    },
  });

  if (!user) {
    return res.status(401).json({ error: "Invalid user" });
  }

  req.user = user;

  requestContext.run({ userId: user.id }, () => {
    next();
  });
}