import {
  getDashboardSummary,
  globalErpSearch,
} from '../services/dashboard.service.js';

export async function dashboardSummaryController(req, res, next) {
  try {
    const summary = await getDashboardSummary(req.user);
    res.json({ ok: true, ...summary });
  } catch (error) {
    next(error);
  }
}

export async function globalSearchController(req, res, next) {
  try {
    const results = await globalErpSearch(req.user, req.query.q || '');
    res.json({ ok: true, results });
  } catch (error) {
    next(error);
  }
}
