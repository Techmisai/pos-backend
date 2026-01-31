import { seedUsers } from "./users";
import { seedSettings } from "./settings";
import { seedMenuItems } from "./menuItems";
import { seedSessions } from "./sessions";
import { seedTables } from "./tables";

export async function runAllSeeds() {
  
  await seedUsers();
  // await seedSettings();
  // await seedTables();
  // await seedSessions();
  // await seedMenuItems();
  // await seedUsers();

  console.log("✅ All seeders completed");
}