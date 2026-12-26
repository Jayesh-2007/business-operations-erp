import { Router } from 'express';
import { listAuditLogsController } from '../controllers/audit.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { requireModuleAccess } from '../middleware/rbac.middleware.js';

const router = Router();

router.use(requireAuth);

router.get('/', requireModuleAccess('auditLogs', 'view'), listAuditLogsController);

export default router;
