import { Router } from 'express';
import {
  dashboardSummaryController,
  globalSearchController,
} from '../controllers/dashboard.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';

const router = Router();

router.use(requireAuth);

router.get('/summary', dashboardSummaryController);
router.get('/search', globalSearchController);

export default router;
