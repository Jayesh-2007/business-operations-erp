import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  FileText,
  Pencil,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { listAuditLogsApi } from '../../api/audit.js';
import { fetchStaffApi } from '../../api/auth.js';

const MODULES = ['Product', 'BoM', 'Sales', 'Purchase', 'Manufacturing', 'Users'];
const ACTIONS = ['Create', 'Update', 'Delete'];

const ACTION_BADGE = {
  Create: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Update: 'bg-amber-50 text-amber-700 border-amber-200',
  Delete: 'bg-rose-50 text-rose-700 border-rose-200',
};

export function AuditLogsPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const [draftFilters, setDraftFilters] = useState({
    fromDate: searchParams.get('fromDate') || '',
    toDate: searchParams.get('toDate') || '',
    userId: searchParams.get('userId') || '',
    module: searchParams.get('module') || '',
    action: searchParams.get('action') || '',
    search: searchParams.get('search') || '',
  });

  const [appliedFilters, setAppliedFilters] = useState(draftFilters);
  const [page, setPage] = useState(1);

  const { data: staffData } = useQuery({
    queryKey: ['staff-directory'],
    queryFn: fetchStaffApi,
  });

  const { data, isLoading } = useQuery({
    queryKey: ['audit-logs', appliedFilters, page],
    queryFn: () => listAuditLogsApi({ ...appliedFilters, page, limit: 15 }),
  });

  const staff = staffData?.staff || [];
  const logs = data?.logs || [];
  const kpis = data?.kpis || {
    totalLogs: 0,
    createActions: 0,
    updateActions: 0,
    deleteActions: 0,
  };
  const pagination = data?.pagination || { page: 1, totalPages: 1, total: 0 };

  const applyFilters = (e) => {
    e?.preventDefault();
    setPage(1);
    setAppliedFilters(draftFilters);
    const nextParams = {};
    for (const [k, v] of Object.entries(draftFilters)) {
      if (v) nextParams[k] = v;
    }
    setSearchParams(nextParams);
  };

  const resetFilters = () => {
    const empty = {
      fromDate: '',
      toDate: '',
      userId: '',
      module: '',
      action: '',
      search: '',
    };
    setDraftFilters(empty);
    setAppliedFilters(empty);
    setPage(1);
    setSearchParams({});
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Audit Logs</h1>
        <p className="text-xs text-slate-500">
          Complete traceability across status changes, quantities, prices, deliveries & manufacturing
        </p>
      </div>

      {/* 4 Color-Coded KPI Cards (Blue, Green, Orange, Red per Excalidraw) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-sky-700 text-white p-4 shadow-xs flex items-center justify-between">
          <div>
            <div className="text-xs text-sky-100 font-medium">Total Logs</div>
            <div className="text-2xl font-bold mt-1">{kpis.totalLogs}</div>
            <div className="text-[11px] text-sky-200 mt-0.5">All time logs</div>
          </div>
          <FileText className="w-8 h-8 text-sky-200/80" />
        </div>

        <div className="rounded-xl bg-emerald-600 text-white p-4 shadow-xs flex items-center justify-between">
          <div>
            <div className="text-xs text-emerald-100 font-medium">Create Actions</div>
            <div className="text-2xl font-bold mt-1">{kpis.createActions}</div>
            <div className="text-[11px] text-emerald-100 mt-0.5">Records Created</div>
          </div>
          <FilePlus2 className="w-8 h-8 text-emerald-200/80" />
        </div>

        <div className="rounded-xl bg-amber-500 text-slate-950 p-4 shadow-xs flex items-center justify-between">
          <div>
            <div className="text-xs text-amber-950/80 font-semibold">Update Actions</div>
            <div className="text-2xl font-bold mt-1">{kpis.updateActions}</div>
            <div className="text-[11px] text-amber-950/75 mt-0.5">Records Updated</div>
          </div>
          <Pencil className="w-8 h-8 text-amber-950/60" />
        </div>

        <div className="rounded-xl bg-rose-600 text-white p-4 shadow-xs flex items-center justify-between">
          <div>
            <div className="text-xs text-rose-100 font-medium">Delete Actions</div>
            <div className="text-2xl font-bold mt-1">{kpis.deleteActions}</div>
            <div className="text-[11px] text-rose-100 mt-0.5">Records Deleted</div>
          </div>
          <Trash2 className="w-8 h-8 text-rose-200/80" />
        </div>
      </div>

      {/* Filter Bar */}
      <form
        onSubmit={applyFilters}
        className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3 items-end"
      >
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">From Date</label>
          <input
            type="date"
            value={draftFilters.fromDate}
            onChange={(e) => setDraftFilters((p) => ({ ...p, fromDate: e.target.value }))}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">To Date</label>
          <input
            type="date"
            value={draftFilters.toDate}
            onChange={(e) => setDraftFilters((p) => ({ ...p, toDate: e.target.value }))}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">User</label>
          <select
            value={draftFilters.userId}
            onChange={(e) => setDraftFilters((p) => ({ ...p, userId: e.target.value }))}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          >
            <option value="">All Users</option>
            {staff.map((u) => (
              <option key={u._id} value={u._id}>
                {u.name || u.loginId}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Module</label>
          <select
            value={draftFilters.module}
            onChange={(e) => setDraftFilters((p) => ({ ...p, module: e.target.value }))}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          >
            <option value="">All Modules</option>
            {MODULES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Actions</label>
          <select
            value={draftFilters.action}
            onChange={(e) => setDraftFilters((p) => ({ ...p, action: e.target.value }))}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          >
            <option value="">All Actions</option>
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Record / Field</label>
          <input
            type="text"
            value={draftFilters.search}
            onChange={(e) => setDraftFilters((p) => ({ ...p, search: e.target.value }))}
            placeholder="e.g. SO-000001"
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="submit"
            className="flex-1 py-1.5 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
          >
            Filter
          </button>
          <button
            type="button"
            onClick={resetFilters}
            className="py-1.5 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>
      </form>

      {/* 9-Column Audit Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        {isLoading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading Audit Logs...</div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No audit records match the selected filters.
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
              <tr>
                <th className="px-3 py-2.5">Date & Time</th>
                <th className="px-3 py-2.5">User</th>
                <th className="px-3 py-2.5">Module</th>
                <th className="px-3 py-2.5">Record Type</th>
                <th className="px-3 py-2.5">Record ID</th>
                <th className="px-3 py-2.5">Action</th>
                <th className="px-3 py-2.5">Field Changed</th>
                <th className="px-3 py-2.5">Old Value</th>
                <th className="px-3 py-2.5">New Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((log) => (
                <tr key={log._id} className="hover:bg-slate-50">
                  <td className="px-3 py-2.5 whitespace-nowrap text-slate-500">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="px-3 py-2.5 font-medium text-slate-800">
                    {log.performedByName}
                  </td>
                  <td className="px-3 py-2.5 font-medium text-slate-700">{log.module}</td>
                  <td className="px-3 py-2.5 text-slate-600">{log.recordType}</td>
                  <td className="px-3 py-2.5 font-mono text-slate-800">
                    {log.recordReference}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold ${
                        ACTION_BADGE[log.action] || 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {log.action}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-slate-700">{log.fieldChanged}</td>
                  <td className="px-3 py-2.5 text-slate-500">{log.oldValue}</td>
                  <td className="px-3 py-2.5 font-medium text-slate-900">{log.newValue}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
          <span>
            Showing page <strong>{pagination.page}</strong> of{' '}
            <strong>{pagination.totalPages}</strong> ({pagination.total} matching logs)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded border border-slate-300 bg-white disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="p-1.5 rounded border border-slate-300 bg-white disabled:opacity-40"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
