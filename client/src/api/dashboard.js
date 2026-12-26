import { apiClient } from './client.js';

export async function fetchDashboardSummaryApi() {
  const { data } = await apiClient.get('/dashboard/summary');
  return data;
}

export async function globalSearchApi(q) {
  const { data } = await apiClient.get('/dashboard/search', { params: { q } });
  return data;
}
