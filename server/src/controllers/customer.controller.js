import {
  createCustomer,
  deleteCustomer,
  getCustomerById,
  listCustomers,
  updateCustomer,
} from '../services/customer.service.js';

export async function listCustomersController(req, res, next) {
  try {
    const customers = await listCustomers(req.query.search || '');
    res.json({ ok: true, customers });
  } catch (error) {
    next(error);
  }
}

export async function getCustomerController(req, res, next) {
  try {
    const customer = await getCustomerById(req.params.id);
    res.json({ ok: true, customer });
  } catch (error) {
    next(error);
  }
}

export async function createCustomerController(req, res, next) {
  try {
    const customer = await createCustomer(req.body);
    res.status(201).json({ ok: true, customer });
  } catch (error) {
    next(error);
  }
}

export async function updateCustomerController(req, res, next) {
  try {
    const customer = await updateCustomer(req.params.id, req.body);
    res.json({ ok: true, customer });
  } catch (error) {
    next(error);
  }
}

export async function deleteCustomerController(req, res, next) {
  try {
    const customer = await deleteCustomer(req.params.id);
    res.json({ ok: true, customer });
  } catch (error) {
    next(error);
  }
}
