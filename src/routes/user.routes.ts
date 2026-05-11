import { Router } from "express";
import { createUser, deleteUser, listUsers, loginUser, setUserActive, updateUser } from "../services/user.service";

const router = Router();

router.get("/", async (_req, res) => {
  const users = await listUsers();
  res.json(users);
});

router.post("/", async (req, res) => {
  try {
    const user = await createUser(req.body);
    res.json(user);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.post("/login", async (req, res) => {
  try {
    const user = await loginUser(req.body);
    res.json(user);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.patch("/:id", async (req, res) => {
  const user = await updateUser(req.params.id, req.body);
  res.json(user);
});

router.patch("/:id/active", async (req, res) => {
  const user = await setUserActive(req.params.id, !!req.body.isActive);
  res.json(user);
});

router.delete("/:id", async (req, res) => {
  await deleteUser(req.params.id);
  res.json({ message: "User deleted" });
});

export default router;