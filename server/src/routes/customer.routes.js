import { Router } from 'express';
import {
  createCustomerController,
  deleteCustomerController,
  getCustomerController,
  listCustomersController,
  updateCustomerController,
} from '../controllers/customer.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { requireModuleAccess } from '../middleware/rbac.middleware.js';
import { validateRequest } from '../middleware/validate.middleware.js';
import {
  createCustomerSchema,
  updateCustomerSchema,
} from '../services/customer.service.js';

const router = Router();

router.use(requireAuth);

router.get('/', requireModuleAccess('sales', 'view'), listCustomersController);
router.get('/:id', requireModuleAccess('sales', 'view'), getCustomerController);
router.post(
  '/',
  requireModuleAccess('sales', 'create'),
  validateRequest(createCustomerSchema),
  createCustomerController
);
router.patch(
  '/:id',
  requireModuleAccess('sales', 'edit'),
  validateRequest(updateCustomerSchema),
  updateCustomerController
);
router.delete('/:id', requireModuleAccess('sales', 'delete'), deleteCustomerController);

export default router;
