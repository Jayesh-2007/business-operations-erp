import { z } from 'zod';
import { AppError } from '../middleware/error.middleware.js';
import { getNextSequence } from '../models/Counter.js';
import { Customer } from '../models/Customer.js';

export const createCustomerSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required').max(120),
  address: z.string().trim().max(300).optional().default(''),
  email: z.string().trim().email('Invalid email').or(z.literal('')).optional().default(''),
  phone: z.string().trim().max(30).optional().default(''),
});

export const updateCustomerSchema = createCustomerSchema.partial();

export async function listCustomers(search = '') {
  const query = { isActive: true };
  if (search.trim()) {
    const regex = new RegExp(search.trim(), 'i');
    query.$or = [{ name: regex }, { code: regex }, { address: regex }];
  }
  return Customer.find(query).sort({ name: 1 });
}

export async function getCustomerById(id) {
  const customer = await Customer.findById(id);
  if (!customer || !customer.isActive) throw new AppError('Customer not found', 404);
  return customer;
}

export async function createCustomer(payload) {
  const existing = await Customer.findOne({ name: payload.name, isActive: true });
  if (existing) {
    throw new AppError(`Customer "${payload.name}" already exists`, 409);
  }
  const code = await getNextSequence('customer', 'CUST');
  return Customer.create({
    code,
    name: payload.name,
    address: payload.address || '',
    email: payload.email || '',
    phone: payload.phone || '',
  });
}

export async function updateCustomer(id, payload) {
  const customer = await Customer.findById(id);
  if (!customer || !customer.isActive) throw new AppError('Customer not found', 404);

  if (payload.name !== undefined) customer.name = payload.name;
  if (payload.address !== undefined) customer.address = payload.address;
  if (payload.email !== undefined) customer.email = payload.email;
  if (payload.phone !== undefined) customer.phone = payload.phone;

  await customer.save();
  return customer;
}

export async function deleteCustomer(id) {
  const customer = await Customer.findById(id);
  if (!customer) throw new AppError('Customer not found', 404);
  customer.isActive = false;
  await customer.save();
  return customer;
}
