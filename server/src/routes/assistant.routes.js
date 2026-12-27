import { Router } from 'express';
import {
  getAssistantContextController,
  getAssistantLogController,
  listAssistantLogsController,
  resolveWorkerController,
} from '../controllers/assistant.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { requireSystemAdmin } from '../middleware/rbac.middleware.js';
import { validateRequest } from '../middleware/validate.middleware.js';
import { resolveWorkerSchema } from '../services/assistantContext.service.js';

const router = Router();

router.use(requireAuth);

router.get('/context', getAssistantContextController);
router.post(
  '/resolve-worker',
  requireSystemAdmin,
  validateRequest(resolveWorkerSchema),
  resolveWorkerController
);
router.get('/logs', listAssistantLogsController);
router.get('/logs/:id', getAssistantLogController);

export default router;
