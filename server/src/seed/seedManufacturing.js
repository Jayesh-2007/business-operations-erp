import { connectDB } from '../config/db.js';
import { env } from '../config/env.js';
import { Bom } from '../models/Bom.js';
import { ManufacturingOrder } from '../models/ManufacturingOrder.js';
import { Product } from '../models/Product.js';
import { User } from '../models/User.js';
import {
  confirmManufacturingOrder,
  createManufacturingOrder,
} from '../services/manufacturing.service.js';
import { seedSales } from './seedSales.js';

export async function seedManufacturing() {
  await seedSales();

  const existingMos = await ManufacturingOrder.countDocuments();
  if (existingMos > 0) return;

  const [woodenTable, diningTable, ravi] = await Promise.all([
    Product.findOne({ name: 'Wooden Table' }),
    Product.findOne({ name: 'Dining Table' }),
    User.findOne({ loginId: 'ravi0001' }),
  ]);

  if (woodenTable) {
    const tableBom = await Bom.findOne({ finishedProduct: woodenTable._id, isActive: true });
    if (tableBom) {
      const mo1 = await createManufacturingOrder(
        {
          finishedProduct: woodenTable._id.toString(),
          quantity: 5,
          bom: tableBom._id.toString(),
          scheduleDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
          assignee: ravi?._id?.toString(),
        },
        ravi
      );
      await confirmManufacturingOrder(mo1._id, ravi);
    }
  }

  if (diningTable) {
    const diningBom = await Bom.findOne({ finishedProduct: diningTable._id, isActive: true });
    if (diningBom) {
      await createManufacturingOrder(
        {
          finishedProduct: diningTable._id.toString(),
          quantity: 3,
          bom: diningBom._id.toString(),
          scheduleDate: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000),
          assignee: ravi?._id?.toString(),
        },
        ravi
      );
    }
  }
}

if (process.argv[1]?.endsWith('seedManufacturing.js')) {
  connectDB(env.MONGODB_URI)
    .then(async () => {
      await seedManufacturing();
      console.log('Seeded sample Manufacturing Orders.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Manufacturing seed failed:', err.message);
      process.exit(1);
    });
}
