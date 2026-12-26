import { Router } from 'express';
import {
  cancelSalesOrderController,
  confirmSalesOrderController,
  createSalesOrderController,
  deliverSalesOrderController,
  getSalesOrderController,
  listSalesOrdersController,
  previewImpactController,
  traceabilityController,
  updateSalesOrderController,
} from '../controllers/sales.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { requireModuleAccess } from '../middleware/rbac.middleware.js';
import { validateRequest } from '../middleware/validate.middleware.js';
import {
  createSalesOrderSchema,
  deliverSalesOrderSchema,
  updateSalesOrderSchema,
} from '../services/sales.service.js';

const router = Router();

router.use(requireAuth);

router.get('/', requireModuleAccess('sales', 'view'), listSalesOrdersController);
router.get('/:id', requireModuleAccess('sales', 'view'), getSalesOrderController);
router.get('/:id/preview-impact', requireModuleAccess('sales', 'view'), previewImpactController);
router.get('/:id/traceability', requireModuleAccess('sales', 'view'), traceabilityController);
router.post(
  '/',
  requireModuleAccess('sales', 'create'),
  validateRequest(createSalesOrderSchema),
  createSalesOrderController
);
router.patch(
  '/:id',
  requireModuleAccess('sales', 'edit'),
  validateRequest(updateSalesOrderSchema),
  updateSalesOrderController
);
router.post(
  '/:id/confirm',
  requireModuleAccess('sales', 'approve'),
  confirmSalesOrderController
);
router.post(
  '/:id/deliver',
  requireModuleAccess('sales', 'edit'),
  validateRequest(deliverSalesOrderSchema),
  deliverSalesOrderController
);
router.post(
  '/:id/cancel',
  requireModuleAccess('sales', 'approve'),
  cancelSalesOrderController
);

export default router;
