import { seedUsers } from "./users";
import { seedSettings } from "./settings";
import { seedMenuItems } from "./menuItems";
import { seedSessions } from "./sessions";
import { seedTables } from "./tables";
import { seedAddons } from "./addons";

export async function runAllSeeds() {
  await seedUsers();
  // await seedSettings();
  // await seedTables();
  // await seedSessions();
  // await seedMenuItems();
  // await seedAddons();
}