import { connectDB } from '../config/db.js';
import { env } from '../config/env.js';
import { Customer } from '../models/Customer.js';
import { Product } from '../models/Product.js';
import { SalesOrder } from '../models/SalesOrder.js';
import { User } from '../models/User.js';
import { createCustomer } from '../services/customer.service.js';
import { confirmSalesOrder, createSalesOrder } from '../services/sales.service.js';
import { seedBoms } from './seedBoms.js';
import { seedPurchases } from './seedPurchases.js';

const DEMO_CUSTOMERS = [
  {
    name: 'Suzuki India',
    address: 'Plot 5, Cyber Hub, Gurugram',
    email: 'procurement@suzuki.in',
    phone: '+91 9811001100',
  },
  {
    name: 'MRF Ltd.',
    address: '124 Greams Road, Chennai',
    email: 'orders@mrfltd.in',
    phone: '+91 9840002200',
  },
];

export async function seedSales() {
  await seedPurchases();
  await seedBoms();

  const custMap = {};
  for (const c of DEMO_CUSTOMERS) {
    let existing = await Customer.findOne({ name: c.name, isActive: true });
    if (!existing) {
      existing = await createCustomer(c);
    }
    custMap[c.name] = existing;
  }

  const [officeChair, woodenTable, mahesh] = await Promise.all([
    Product.findOne({ name: 'Office Chair' }),
    Product.findOne({ name: 'Wooden Table' }),
    User.findOne({ loginId: 'mahesh01' }),
  ]);

  const existingSos = await SalesOrder.countDocuments();
  if (existingSos === 0 && officeChair && woodenTable) {
    // MTS example from PDF: 10 Office Chairs from 100 in stock (no procurement triggered)
    const so1 = await createSalesOrder(
      {
        customer: custMap['Suzuki India']._id.toString(),
        expectedDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
        salesPerson: mahesh?._id?.toString(),
        items: [{ product: officeChair._id.toString(), orderedQty: 10 }],
        notes: 'MTS stock order',
      },
      mahesh
    );
    await confirmSalesOrder(so1._id, mahesh);

    // MTO draft ready to demo confirming (Wooden Table: 2 in stock, order 10 -> shortage 8)
    await createSalesOrder(
      {
        customer: custMap['MRF Ltd.']._id.toString(),
        expectedDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
        salesPerson: mahesh?._id?.toString(),
        items: [{ product: woodenTable._id.toString(), orderedQty: 10 }],
        notes: 'Ready to confirm MTO demo order',
      },
      mahesh
    );
  }
}

if (process.argv[1]?.endsWith('seedSales.js')) {
  connectDB(env.MONGODB_URI)
    .then(async () => {
      await seedSales();
      console.log('Seeded Customers & sample Sales Orders.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Sales seed failed:', err.message);
      process.exit(1);
    });
}
