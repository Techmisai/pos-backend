import { seedSettings } from "./settings";
import { seedMenuItems } from "./menuItems";
import { seedSessions } from "./sessions";
import { seedUsers } from "./users";

export async function runAllSeeds() {

  await seedSettings();
  // await seedSessions();
  // await seedMenuItems();
  // await seedUsers();

  console.log("✅ All seeders completed");
}