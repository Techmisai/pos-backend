import { prisma } from "../../src/db/prisma";
import { SESSIONS } from "../../src/constants";

export async function seedMenuItems() {
  console.log("🌱 Seeding categories...");

  const categoryNames = [
    "Tiffin",
    "Meals & Rice",
    "Biryani",
    "Chinese",
    "Snacks",
    "Beverages",
    "Add-ons",
  ];

  // Create categories if not exists
  for (const name of categoryNames) {
    await prisma.category.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }

  // Fetch categories
  const categories = await prisma.category.findMany();

  const categoryMap: Record<string, string> = {};
  categories.forEach((c) => {
    categoryMap[c.name] = c.id;
  });

  console.log("✅ Categories ready");

  console.log("🌱 Seeding menu items...");

  const items = [
    /* ───────── TIFFIN ───────── */
    { name: "Idly", price: 40, category: "Tiffin" },
    { name: "Ghee Idly", price: 55, category: "Tiffin" },
    { name: "Dosa", price: 60, category: "Tiffin" },
    { name: "Ghee Dosa", price: 75, category: "Tiffin" },
    { name: "Masala Dosa", price: 80, category: "Tiffin" },
    { name: "Onion Dosa", price: 70, category: "Tiffin" },
    { name: "Rava Dosa", price: 90, category: "Tiffin" },
    { name: "Pongal", price: 60, category: "Tiffin" },
    { name: "Vada", price: 15, category: "Tiffin" },
    { name: "Poori", price: 50, category: "Tiffin" },
    { name: "Chappathi", price: 45, category: "Tiffin" },
    { name: "Upma", price: 45, category: "Tiffin" },
    { name: "Kesari", price: 30, category: "Tiffin" },
    { name: "Appam", price: 40, category: "Tiffin" },
    { name: "Idiyappam", price: 50, category: "Tiffin" },
    { name: "Mini Tiffin", price: 120, category: "Tiffin" },
    { name: "Set Dosa", price: 70, category: "Tiffin" },
    { name: "Kal Dosa", price: 65, category: "Tiffin" },
    { name: "Kara Pongal", price: 65, category: "Tiffin" },
    { name: "Butter Pongal", price: 75, category: "Tiffin" },

    /* ───────── MEALS & RICE ───────── */
    { name: "Meals", price: 120, category: "Meals & Rice" },
    { name: "Mini Meals", price: 90, category: "Meals & Rice" },
    { name: "Curd Rice", price: 60, category: "Meals & Rice" },
    { name: "Lemon Rice", price: 55, category: "Meals & Rice" },
    { name: "Tomato Rice", price: 60, category: "Meals & Rice" },
    { name: "Sambar Rice", price: 65, category: "Meals & Rice" },

    /* ───────── BIRYANI ───────── */
    { name: "Veg Biryani", price: 130, category: "Biryani" },
    { name: "Mushroom Biryani", price: 150, category: "Biryani" },
    { name: "Paneer Biryani", price: 160, category: "Biryani" },

    /* ───────── CHINESE ───────── */
    { name: "Veg Fried Rice", price: 100, category: "Chinese" },
    { name: "Gobi Fried Rice", price: 120, category: "Chinese" },
    { name: "Mushroom Fried Rice", price: 130, category: "Chinese" },
    { name: "Paneer Fried Rice", price: 140, category: "Chinese" },
    { name: "Veg Noodles", price: 110, category: "Chinese" },
    { name: "Gobi Noodles", price: 130, category: "Chinese" },
    { name: "Mushroom Noodles", price: 140, category: "Chinese" },
    { name: "Paneer Noodles", price: 150, category: "Chinese" },
    { name: "Veg Manchurian", price: 130, category: "Chinese" },
    { name: "Gobi Manchurian", price: 140, category: "Chinese" },
    { name: "Paneer Manchurian", price: 160, category: "Chinese" },

    /* ───────── SNACKS ───────── */
    { name: "French Fries", price: 90, category: "Snacks" },
    { name: "Veg Sandwich", price: 60, category: "Snacks" },
    { name: "Grill Sandwich", price: 90, category: "Snacks" },
    { name: "Cheese Sandwich", price: 100, category: "Snacks" },
    { name: "Cutlet", price: 40, category: "Snacks" },
    { name: "Veg Roll", price: 70, category: "Snacks" },

    /* ───────── BEVERAGES ───────── */
    { name: "Tea", price: 15, category: "Beverages" },
    { name: "Coffee", price: 20, category: "Beverages" },
    { name: "Boost", price: 25, category: "Beverages" },
    { name: "Horlicks", price: 25, category: "Beverages" },
    { name: "Badam Milk", price: 40, category: "Beverages" },
    { name: "Milk", price: 20, category: "Beverages" },
    { name: "Hot Chocolate", price: 45, category: "Beverages" },

    /* ───────── ADD-ONS ───────── */
    { name: "Curd", price: 20, category: "Add-ons" },
    { name: "Extra Sambar", price: 15, category: "Add-ons" },
    { name: "Extra Poriyal", price: 25, category: "Add-ons" },
  ];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];

    await prisma.menuItem.upsert({
      where: { serialNo: i + 1 },
      update: {},
      create: {
        serialNo: i + 1,
        name: item.name,
        price: item.price,
        parcelPrice: Math.round(item.price * 1.2),
        premiumPrice: Math.round(item.price * 1.3),
        selfServicePrice: Math.round(item.price * 1.1),
        session:
          i < 20
            ? SESSIONS.BREAKFAST
            : i < 40
            ? SESSIONS.LUNCH
            : SESSIONS.DINNER,
        categoryId: categoryMap[item.category],
        isEnabled: true,
        isActive: true,
        sessionOverride: false,
      },
    });
  }

  console.log("✅ Menu items & categories seeded successfully");
}