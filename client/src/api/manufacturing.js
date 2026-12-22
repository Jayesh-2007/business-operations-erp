import { apiClient } from './client.js';

export async function listMosApi({ search = '', status = '', mine = false } = {}) {
  const params = {};
  if (search) params.search = search;
  if (status) params.status = status;
  if (mine) params.mine = 'true';
  const { data } = await apiClient.get('/manufacturing-orders', { params });
  return data;
}

export async function getMoApi(id) {
  const { data } = await apiClient.get(`/manufacturing-orders/${id}`);
  return data;
}

export async function createMoApi(payload) {
  const { data } = await apiClient.post('/manufacturing-orders', payload);
  return data;
}

export async function updateMoApi(id, payload) {
  const { data } = await apiClient.patch(`/manufacturing-orders/${id}`, payload);
  return data;
}

export async function confirmMoApi(id) {
  const { data } = await apiClient.post(`/manufacturing-orders/${id}/confirm`);
  return data;
}

export async function startMoApi(id) {
  const { data } = await apiClient.post(`/manufacturing-orders/${id}/start`);
  return data;
}

export async function startWorkOrderApi(moId, woId) {
  const { data } = await apiClient.post(`/manufacturing-orders/${moId}/work-orders/${woId}/start`);
  return data;
}

export async function completeWorkOrderApi(moId, woId, payload = {}) {
  const { data } = await apiClient.post(
    `/manufacturing-orders/${moId}/work-orders/${woId}/complete`,
    payload
  );
  return data;
}

export async function produceMoApi(id, payload = {}) {
  const { data } = await apiClient.post(`/manufacturing-orders/${id}/produce`, payload);
  return data;
}

export async function cancelMoApi(id) {
  const { data } = await apiClient.post(`/manufacturing-orders/${id}/cancel`);
  return data;
}
