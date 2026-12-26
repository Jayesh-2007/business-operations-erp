import { listAuditLogs } from '../services/audit.service.js';

export async function listAuditLogsController(req, res, next) {
  try {
    const result = await listAuditLogs({
      fromDate: req.query.fromDate || '',
      toDate: req.query.toDate || '',
      userId: req.query.userId || '',
      module: req.query.module || '',
      action: req.query.action || '',
      search: req.query.search || '',
      page: req.query.page || 1,
      limit: req.query.limit || 20,
    });
    res.json({ ok: true, ...result });
  } catch (error) {
    next(error);
  }
}
