import { seedSettings } from "./settings";
import { seedMenuItems } from "./menuItems";
import { seedSessions } from "./sessions";
import { seedUsers } from "./users";
import { seedTables } from "./tables";

export async function runAllSeeds() {

  // await seedSettings();
  // await seedTables();
  // await seedSessions();
  // await seedMenuItems();
  // await seedUsers();

  console.log("✅ All seeders completed");
}