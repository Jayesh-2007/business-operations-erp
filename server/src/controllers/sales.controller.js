import {
  cancelSalesOrder,
  confirmSalesOrder,
  createSalesOrder,
  deliverSalesOrder,
  getSalesOrderById,
  getSalesOrderTraceability,
  listSalesOrders,
  previewSalesOrderImpact,
  updateSalesOrder,
} from '../services/sales.service.js';

export async function listSalesOrdersController(req, res, next) {
  try {
    const salesOrders = await listSalesOrders({
      search: req.query.search || '',
      status: req.query.status || '',
      mine: req.query.mine === 'true',
      userId: req.user?._id,
    });
    res.json({ ok: true, salesOrders });
  } catch (error) {
    next(error);
  }
}

export async function getSalesOrderController(req, res, next) {
  try {
    const salesOrder = await getSalesOrderById(req.params.id);
    res.json({ ok: true, salesOrder });
  } catch (error) {
    next(error);
  }
}

export async function createSalesOrderController(req, res, next) {
  try {
    const salesOrder = await createSalesOrder(req.body, req.user);
    res.status(201).json({ ok: true, salesOrder });
  } catch (error) {
    next(error);
  }
}

export async function updateSalesOrderController(req, res, next) {
  try {
    const salesOrder = await updateSalesOrder(req.params.id, req.body, req.user);
    res.json({ ok: true, salesOrder });
  } catch (error) {
    next(error);
  }
}

export async function traceabilityController(req, res, next) {
  try {
    const traceability = await getSalesOrderTraceability(req.params.id);
    res.json({ ok: true, traceability });
  } catch (error) {
    next(error);
  }
}

export async function previewImpactController(req, res, next) {
  try {
    const impact = await previewSalesOrderImpact(req.params.id);
    res.json({ ok: true, impact });
  } catch (error) {
    next(error);
  }
}

export async function confirmSalesOrderController(req, res, next) {
  try {
    const salesOrder = await confirmSalesOrder(req.params.id, req.user);
    res.json({ ok: true, salesOrder });
  } catch (error) {
    next(error);
  }
}

export async function deliverSalesOrderController(req, res, next) {
  try {
    const salesOrder = await deliverSalesOrder(req.params.id, req.body, req.user);
    res.json({ ok: true, salesOrder });
  } catch (error) {
    next(error);
  }
}

export async function cancelSalesOrderController(req, res, next) {
  try {
    const salesOrder = await cancelSalesOrder(req.params.id, req.user);
    res.json({ ok: true, salesOrder });
  } catch (error) {
    next(error);
  }
}
