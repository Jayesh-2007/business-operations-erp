import { AuditLog } from '../models/AuditLog.js';

function stringifyVal(val) {
  if (val === undefined || val === null || val === '') return '—';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  return String(val);
}

/**
 * Append a single audit log entry (transaction-safe when `session` is provided).
 */
export async function recordAudit({
  module,
  recordType,
  recordId,
  recordReference,
  action,
  fieldChanged,
  oldValue = '—',
  newValue = '—',
  actor = null,
  session = null,
}) {
  if (!recordId) return null;

  const doc = {
    module,
    recordType,
    recordId,
    recordReference: recordReference || String(recordId),
    action,
    fieldChanged,
    oldValue: stringifyVal(oldValue),
    newValue: stringifyVal(newValue),
    performedBy: actor?._id || null,
    performedByName: actor?.name || actor?.loginId || 'System',
  };

  const [created] = await AuditLog.create([doc], session ? { session } : {});
  return created;
}

/**
 * Append multiple audit log entries in one call.
 */
export async function recordAuditBatch(entries = [], session = null) {
  const valid = entries.filter((e) => e && e.recordId);
  if (valid.length === 0) return [];

  const docs = valid.map((e) => ({
    module: e.module,
    recordType: e.recordType,
    recordId: e.recordId,
    recordReference: e.recordReference || String(e.recordId),
    action: e.action,
    fieldChanged: e.fieldChanged,
    oldValue: stringifyVal(e.oldValue),
    newValue: stringifyVal(e.newValue),
    performedBy: e.actor?._id || null,
    performedByName: e.actor?.name || e.actor?.loginId || 'System',
  }));

  return AuditLog.create(docs, session ? { session } : {});
}

/**
 * Query Audit Logs with Excalidraw filters (dateRange, user, module, action, search)
 * plus KPI counts (Total Logs, Create Actions, Update Actions, Delete Actions).
 */
export async function listAuditLogs({
  fromDate = '',
  toDate = '',
  userId = '',
  module = '',
  action = '',
  search = '',
  page = 1,
  limit = 20,
} = {}) {
  const query = {};

  if (fromDate || toDate) {
    query.createdAt = {};
    if (fromDate) query.createdAt.$gte = new Date(fromDate);
    if (toDate) {
      const end = new Date(toDate);
      end.setHours(23, 59, 59, 999);
      query.createdAt.$lte = end;
    }
  }

  if (userId) query.performedBy = userId;
  if (module) query.module = module;
  if (action) query.action = action;

  if (search.trim()) {
    const regex = new RegExp(search.trim(), 'i');
    query.$or = [
      { recordReference: regex },
      { fieldChanged: regex },
      { oldValue: regex },
      { newValue: regex },
      { performedByName: regex },
    ];
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(limit) || 20));
  const skip = (pageNum - 1) * pageSize;

  const [logs, totalFiltered, totalLogs, createActions, updateActions, deleteActions] =
    await Promise.all([
      AuditLog.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(pageSize),
      AuditLog.countDocuments(query),
      AuditLog.countDocuments({}),
      AuditLog.countDocuments({ action: 'Create' }),
      AuditLog.countDocuments({ action: 'Update' }),
      AuditLog.countDocuments({ action: 'Delete' }),
    ]);

  return {
    logs,
    kpis: {
      totalLogs,
      createActions,
      updateActions,
      deleteActions,
    },
    pagination: {
      page: pageNum,
      limit: pageSize,
      total: totalFiltered,
      totalPages: Math.max(1, Math.ceil(totalFiltered / pageSize)),
    },
  };
}
