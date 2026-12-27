import { connectDB } from '../config/db.js';
import { env } from '../config/env.js';
import { Product } from '../models/Product.js';
import { createProduct } from '../services/product.service.js';

const DEMO_PRODUCTS = [
  {
    name: 'Wooden Table',
    category: 'Finished Goods',
    aliases: ['લાકડાનું ટેબલ', 'ટેબલ', 'lakda nu table', 'table'],
    isRawMaterial: false,
    unit: 'Units',
    salesPrice: 6500,
    costPrice: 3800,
    onHandQty: 2,
    procureOnDemand: true,
    procurementMethod: 'Manufacturing',
    bomReference: 'BOM-000001',
  },
  {
    name: 'Office Chair',
    category: 'Finished Goods',
    aliases: ['ખુરશી', 'ઓફિસ ખુરશી', 'khurshi', 'chair'],
    isRawMaterial: false,
    unit: 'Units',
    salesPrice: 4200,
    costPrice: 2400,
    onHandQty: 100,
    procureOnDemand: false,
  },
  {
    name: 'Dining Table',
    category: 'Finished Goods',
    aliases: ['ડાઇનિંગ ટેબલ', 'મોટું ટેબલ', 'dining table', 'dining'],
    isRawMaterial: false,
    unit: 'Units',
    salesPrice: 12500,
    costPrice: 7800,
    onHandQty: 5,
    procureOnDemand: true,
    procurementMethod: 'Manufacturing',
    bomReference: 'BOM-000002',
  },
  {
    name: 'Wooden Legs',
    category: 'Raw Materials',
    aliases: ['પાયા', 'ટેબલના પાયા', 'paya', 'lakda na paya', 'legs'],
    isRawMaterial: true,
    unit: 'Units',
    salesPrice: 450,
    costPrice: 280,
    onHandQty: 80,
    procureOnDemand: true,
    procurementMethod: 'Purchase',
    vendorName: 'Plastofact IN',
  },
  {
    name: 'Wooden Top',
    category: 'Raw Materials',
    aliases: ['સાગવાન', 'સાગવાન પાટિયું', 'પાટિયું', 'sagwan', 'patiyu', 'wooden top'],
    isRawMaterial: true,
    unit: 'Units',
    salesPrice: 2200,
    costPrice: 1450,
    onHandQty: 25,
    procureOnDemand: true,
    procurementMethod: 'Purchase',
    vendorName: 'ORM Metals',
  },
  {
    name: 'Screws',
    category: 'Hardware',
    aliases: ['સ્ક્રૂ', 'ખીલી', 'screw', 'khili', 'nut bolt'],
    isRawMaterial: true,
    unit: 'Units',
    salesPrice: 10,
    costPrice: 5,
    onHandQty: 500,
    procureOnDemand: false,
  },
];

export async function seedProducts() {
  for (const item of DEMO_PRODUCTS) {
    const existing = await Product.findOne({ name: item.name });
    if (existing) {
      if ((!existing.aliases || existing.aliases.length === 0) && item.aliases?.length) {
        existing.aliases = item.aliases;
        await existing.save();
      }
      continue;
    }
    await createProduct(item, null);
  }
}

if (process.argv[1]?.endsWith('seedProducts.js')) {
  connectDB(env.MONGODB_URI)
    .then(async () => {
      await seedProducts();
      console.log('Seeded Shiv Furniture Works sample products & opening stock ledger.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Product seed failed:', err.message);
      process.exit(1);
    });
}
