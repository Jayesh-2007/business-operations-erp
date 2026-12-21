import { apiClient } from './client.js';

export async function listCustomersApi(search = '') {
  const { data } = await apiClient.get('/customers', {
    params: search ? { search } : undefined,
  });
  return data;
}

export async function createCustomerApi(payload) {
  const { data } = await apiClient.post('/customers', payload);
  return data;
}

export async function deleteCustomerApi(id) {
  const { data } = await apiClient.delete(`/customers/${id}`);
  return data;
}

export async function listSalesOrdersApi({ search = '', status = '', mine = false } = {}) {
  const params = {};
  if (search) params.search = search;
  if (status) params.status = status;
  if (mine) params.mine = 'true';
  const { data } = await apiClient.get('/sales-orders', { params });
  return data;
}

export async function getSalesOrderApi(id) {
  const { data } = await apiClient.get(`/sales-orders/${id}`);
  return data;
}

export async function createSalesOrderApi(payload) {
  const { data } = await apiClient.post('/sales-orders', payload);
  return data;
}

export async function updateSalesOrderApi(id, payload) {
  const { data } = await apiClient.patch(`/sales-orders/${id}`, payload);
  return data;
}

export async function previewSalesImpactApi(id) {
  const { data } = await apiClient.get(`/sales-orders/${id}/preview-impact`);
  return data;
}

export async function confirmSalesOrderApi(id) {
  const { data } = await apiClient.post(`/sales-orders/${id}/confirm`);
  return data;
}

export async function deliverSalesOrderApi(id, payload) {
  const { data } = await apiClient.post(`/sales-orders/${id}/deliver`, payload);
  return data;
}

export async function cancelSalesOrderApi(id) {
  const { data } = await apiClient.post(`/sales-orders/${id}/cancel`);
  return data;
}
