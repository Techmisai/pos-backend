import { Router } from "express";

import userRoutes from "./user.routes";
import settingsRoutes from "./settings.routes";
import orderRoutes from "./order.routes";
import billRoutes from "./bill.routes";
import addonRoutes from "./addon.routes";
import menuRoutes from "./menu.routes";
import sessionRoutes from "./session.routes";
import tableRoutes from "./table.routes";
import kitchenRoutes from "./kitchen.routes";
import refundRoutes from "./refund.routes";
import dashboardRoutes from "./dashboard.routes";
import reportRoutes from "./report.routes";
import externalRoutes from "./external.routes";
import priceTypeRoutes from "./priceType.routes"; // NEW

const router = Router();

router.use("/users", userRoutes);
router.use("/settings", settingsRoutes);
router.use("/orders", orderRoutes);
router.use("/bills", billRoutes);
router.use("/addon-types", addonRoutes);
router.use("/menu", menuRoutes);
router.use("/categories", menuRoutes);
router.use("/sessions", sessionRoutes);
router.use("/tables", tableRoutes);
router.use("/table-categories", tableRoutes);
router.use("/kitchen", kitchenRoutes);
router.use("/kds", kitchenRoutes);
router.use("/refunds", refundRoutes);
router.use("/dashboard", dashboardRoutes);
router.use("/reports", reportRoutes);
router.use("/day-close", dashboardRoutes);
router.use("/external", externalRoutes);
router.use("/price-types", priceTypeRoutes); // NEW

export default router;