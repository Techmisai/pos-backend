export function requireUser() {
  return (req: any, res: any, next: any) => {
    if (!req.user) {
      return res.status(401).json({
        error: "User not logged in",
      });
    }

    next();
  };
}