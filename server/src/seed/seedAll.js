import { connectDB } from '../config/db.js';
import { env } from '../config/env.js';
import { seedBoms } from './seedBoms.js';
import { seedManufacturing } from './seedManufacturing.js';
import { seedProducts } from './seedProducts.js';
import { seedPurchases } from './seedPurchases.js';
import { seedSales } from './seedSales.js';
import { seedUsers } from './seedUsers.js';

export async function seedAll() {
  await seedUsers();
  await seedProducts();
  await seedBoms();
  await seedPurchases();
  await seedSales();
  await seedManufacturing();
}

if (process.argv[1]?.endsWith('seedAll.js')) {
  connectDB(env.MONGODB_URI)
    .then(async () => {
      await seedAll();
      console.log('Seeded complete Shiv Furniture Works Mini ERP dataset.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Master seed failed:', err.message);
      process.exit(1);
    });
}
