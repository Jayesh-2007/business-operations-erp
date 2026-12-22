import {
  cancelManufacturingOrder,
  completeWorkOrder,
  confirmManufacturingOrder,
  createManufacturingOrder,
  getManufacturingOrderById,
  listManufacturingOrders,
  produceManufacturingOrder,
  startManufacturingOrder,
  startWorkOrder,
  updateManufacturingOrder,
} from '../services/manufacturing.service.js';

export async function listMosController(req, res, next) {
  try {
    const manufacturingOrders = await listManufacturingOrders({
      search: req.query.search || '',
      status: req.query.status || '',
      mine: req.query.mine === 'true',
      userId: req.user?._id,
    });
    res.json({ ok: true, manufacturingOrders });
  } catch (error) {
    next(error);
  }
}

export async function getMoController(req, res, next) {
  try {
    const manufacturingOrder = await getManufacturingOrderById(req.params.id);
    res.json({ ok: true, manufacturingOrder });
  } catch (error) {
    next(error);
  }
}

export async function createMoController(req, res, next) {
  try {
    const manufacturingOrder = await createManufacturingOrder(req.body, req.user);
    res.status(201).json({ ok: true, manufacturingOrder });
  } catch (error) {
    next(error);
  }
}

export async function updateMoController(req, res, next) {
  try {
    const manufacturingOrder = await updateManufacturingOrder(req.params.id, req.body);
    res.json({ ok: true, manufacturingOrder });
  } catch (error) {
    next(error);
  }
}

export async function confirmMoController(req, res, next) {
  try {
    const manufacturingOrder = await confirmManufacturingOrder(req.params.id, req.user);
    res.json({ ok: true, manufacturingOrder });
  } catch (error) {
    next(error);
  }
}

export async function startMoController(req, res, next) {
  try {
    const manufacturingOrder = await startManufacturingOrder(req.params.id, req.user);
    res.json({ ok: true, manufacturingOrder });
  } catch (error) {
    next(error);
  }
}

export async function startWorkOrderController(req, res, next) {
  try {
    const manufacturingOrder = await startWorkOrder(
      req.params.id,
      req.params.woId,
      req.user
    );
    res.json({ ok: true, manufacturingOrder });
  } catch (error) {
    next(error);
  }
}

export async function completeWorkOrderController(req, res, next) {
  try {
    const manufacturingOrder = await completeWorkOrder(
      req.params.id,
      req.params.woId,
      req.body,
      req.user
    );
    res.json({ ok: true, manufacturingOrder });
  } catch (error) {
    next(error);
  }
}

export async function produceMoController(req, res, next) {
  try {
    const manufacturingOrder = await produceManufacturingOrder(
      req.params.id,
      req.body,
      req.user
    );
    res.json({ ok: true, manufacturingOrder });
  } catch (error) {
    next(error);
  }
}

export async function cancelMoController(req, res, next) {
  try {
    const manufacturingOrder = await cancelManufacturingOrder(req.params.id, req.user);
    res.json({ ok: true, manufacturingOrder });
  } catch (error) {
    next(error);
  }
}
