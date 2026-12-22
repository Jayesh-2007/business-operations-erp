import { Router } from 'express';
import {
  cancelMoController,
  completeWorkOrderController,
  confirmMoController,
  createMoController,
  getMoController,
  listMosController,
  produceMoController,
  startMoController,
  startWorkOrderController,
  updateMoController,
} from '../controllers/manufacturing.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { requireModuleAccess } from '../middleware/rbac.middleware.js';
import { validateRequest } from '../middleware/validate.middleware.js';
import {
  completeWorkOrderSchema,
  createMoSchema,
  produceMoSchema,
  updateMoSchema,
} from '../services/manufacturing.service.js';

const router = Router();

router.use(requireAuth);

router.get('/', requireModuleAccess('manufacturing', 'view'), listMosController);
router.get('/:id', requireModuleAccess('manufacturing', 'view'), getMoController);
router.post(
  '/',
  requireModuleAccess('manufacturing', 'create'),
  validateRequest(createMoSchema),
  createMoController
);
router.patch(
  '/:id',
  requireModuleAccess('manufacturing', 'edit'),
  validateRequest(updateMoSchema),
  updateMoController
);
router.post(
  '/:id/confirm',
  requireModuleAccess('manufacturing', 'edit'),
  confirmMoController
);
router.post(
  '/:id/start',
  requireModuleAccess('manufacturing', 'edit'),
  startMoController
);
router.post(
  '/:id/work-orders/:woId/start',
  requireModuleAccess('manufacturing', 'edit'),
  startWorkOrderController
);
router.post(
  '/:id/work-orders/:woId/complete',
  requireModuleAccess('manufacturing', 'edit'),
  validateRequest(completeWorkOrderSchema),
  completeWorkOrderController
);
router.post(
  '/:id/produce',
  requireModuleAccess('manufacturing', 'edit'),
  validateRequest(produceMoSchema),
  produceMoController
);
router.post(
  '/:id/cancel',
  requireModuleAccess('manufacturing', 'edit'),
  cancelMoController
);

export default router;
