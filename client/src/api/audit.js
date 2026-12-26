import { apiClient } from './client.js';

export async function listAuditLogsApi(params = {}) {
  const clean = {};
  for (const [k, v] of Object.entries(params)) {
    if (v !== '' && v !== undefined && v !== null) clean[k] = v;
  }
  const { data } = await apiClient.get('/audit-logs', { params: clean });
  return data;
}

export async function fetchSalesTraceabilityApi(soId) {
  const { data } = await apiClient.get(`/sales-orders/${soId}/traceability`);
  return data;
}
