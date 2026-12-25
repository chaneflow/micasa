/**
 * Web 管理后台 API 请求集合
 * 按工作台、聚会、回执、来客、分类、菜品、上传、活动、指南、配置与热备分组封装。
 */
import { ref } from 'vue';
import { apiRequest } from './http.js';

/** 共享的待审批临时做客申请数量（驱动侧边栏徽标与工作台同步） */
export const pendingDropInCount = ref(0);

export function setPendingDropInCount(count) {
  pendingDropInCount.value = Number(count || 0);
}

export async function refreshPendingDropInCount() {
  try {
    const res = await apiRequest('/api/admin/drop-ins/pending-count', { silent: true });
    setPendingDropInCount(res?.count || 0);
  } catch {
    // 忽略后台角标轮询偶发失败
  }
}

export const adminApi = {
  login(password) {
    return apiRequest('/api/admin/login', { method: 'POST', body: { password } });
  },

  getDashboard(gatheringId) {
    const q = gatheringId ? `?gatheringId=${gatheringId}` : '';
    return apiRequest(`/api/admin/dashboard${q}`);
  },

  saveCheckedState(gatheringId, payload) {
    // 支持单键增量 { key, checked }（防双人划勾竞态）或兼容全量 { checkedState }
    const body =
      payload && typeof payload === 'object' && 'key' in payload
        ? { key: payload.key, checked: Boolean(payload.checked) }
        : { checkedState: payload };
    return apiRequest(`/api/admin/gatherings/${gatheringId}/checked-state`, {
      method: 'PATCH',
      body,
    });
  },

  // 聚会场次
  listGatherings() {
    return apiRequest('/api/admin/gatherings');
  },
  createGathering(data) {
    return apiRequest('/api/admin/gatherings', { method: 'POST', body: data });
  },
  updateGathering(id, data) {
    return apiRequest(`/api/admin/gatherings/${id}`, { method: 'PUT', body: data });
  },
  duplicateGathering(id) {
    return apiRequest(`/api/admin/gatherings/${id}/duplicate`, { method: 'POST' });
  },
  updateGatheringStatus(id, data) {
    return apiRequest(`/api/admin/gatherings/${id}/status`, { method: 'POST', body: data });
  },
  deleteGathering(id, preserveCounts = false) {
    return apiRequest(`/api/admin/gatherings/${id}?preserveCounts=${preserveCounts}`, {
      method: 'DELETE',
    });
  },
  getWxaCodeBlob(id) {
    return apiRequest(`/api/admin/gatherings/${id}/wxacode`, { responseType: 'blob' });
  },

  // 回执 CRUD
  listOrders(gatheringId) {
    const q = gatheringId ? `?gatheringId=${gatheringId}` : '';
    return apiRequest(`/api/admin/orders${q}`);
  },
  createOrder(data) {
    return apiRequest('/api/admin/orders', { method: 'POST', body: data });
  },
  updateOrder(id, data) {
    return apiRequest(`/api/admin/orders/${id}`, { method: 'PUT', body: data });
  },
  deleteOrder(id) {
    return apiRequest(`/api/admin/orders/${id}`, { method: 'DELETE' });
  },

  // 来客档案 CRUD
  listUsers() {
    return apiRequest('/api/admin/users');
  },
  createUser(data) {
    return apiRequest('/api/admin/users', { method: 'POST', body: data });
  },
  updateUser(id, data) {
    return apiRequest(`/api/admin/users/${id}`, { method: 'PUT', body: data });
  },
  deleteUser(id) {
    return apiRequest(`/api/admin/users/${id}`, { method: 'DELETE' });
  },
  toggleUserBlock(id, isBlocked) {
    return apiRequest(`/api/admin/users/${id}/block`, { method: 'PATCH', body: { isBlocked } });
  },

  // 分类 CRUD
  listCategories() {
    return apiRequest('/api/admin/categories');
  },
  createCategory(data) {
    return apiRequest('/api/admin/categories', { method: 'POST', body: data });
  },
  updateCategory(id, data) {
    return apiRequest(`/api/admin/categories/${id}`, { method: 'PUT', body: data });
  },
  deleteCategory(id, migrateToCategoryId) {
    const q = migrateToCategoryId ? `?migrateToCategoryId=${migrateToCategoryId}` : '';
    return apiRequest(`/api/admin/categories/${id}${q}`, { method: 'DELETE' });
  },

  // 菜品 CRUD
  listDishes(params = {}) {
    const sp = new URLSearchParams();
    if (params.categoryId) sp.set('categoryId', String(params.categoryId));
    if (params.sortBy) sp.set('sortBy', params.sortBy);
    const q = sp.toString() ? `?${sp.toString()}` : '';
    return apiRequest(`/api/admin/dishes${q}`);
  },
  createDish(data) {
    return apiRequest('/api/admin/dishes', { method: 'POST', body: data });
  },
  updateDish(id, data) {
    return apiRequest(`/api/admin/dishes/${id}`, { method: 'PUT', body: data });
  },
  deleteDish(id) {
    return apiRequest(`/api/admin/dishes/${id}`, { method: 'DELETE' });
  },
  batchDishAvailability(dishIds, isAvailable) {
    return apiRequest('/api/admin/dishes/batch-availability', {
      method: 'PATCH',
      body: { dishIds, isAvailable },
    });
  },

  // 图片上传
  uploadImage(file, type = 'dish', oldUrls = {}) {
    const fd = new FormData();
    fd.append('file', file);
    for (const [k, v] of Object.entries(oldUrls)) {
      if (v) fd.append(k, v);
    }
    return apiRequest(`/api/admin/upload?type=${type}`, {
      method: 'POST',
      body: fd,
    });
  },

  // 预设活动 CRUD
  listActivities() {
    return apiRequest('/api/admin/activities');
  },
  createActivity(data) {
    return apiRequest('/api/admin/activities', { method: 'POST', body: data });
  },
  updateActivity(id, data) {
    return apiRequest(`/api/admin/activities/${id}`, { method: 'PUT', body: data });
  },
  deleteActivity(id) {
    return apiRequest(`/api/admin/activities/${id}`, { method: 'DELETE' });
  },

  // 到家指南 CRUD
  listGuideItems() {
    return apiRequest('/api/admin/guide-items');
  },
  createGuideItem(data) {
    return apiRequest('/api/admin/guide-items', { method: 'POST', body: data });
  },
  updateGuideItem(id, data) {
    return apiRequest(`/api/admin/guide-items/${id}`, { method: 'PUT', body: data });
  },
  deleteGuideItem(id) {
    return apiRequest(`/api/admin/guide-items/${id}`, { method: 'DELETE' });
  },

  // 全站动态配置 & 备份
  getSettings() {
    return apiRequest('/api/admin/settings');
  },
  updateSettings(data) {
    return apiRequest('/api/admin/settings', { method: 'PUT', body: data });
  },
  resetUiCopy() {
    return apiRequest('/api/admin/settings/reset-copy', { method: 'POST' });
  },
  testWebhook(payload) {
    return apiRequest('/api/admin/settings/test-webhook', { method: 'POST', body: payload });
  },
  downloadBackupBlob() {
    return apiRequest('/api/admin/backup/export', { responseType: 'blob' });
  },
  getOpsStats() {
    return apiRequest('/api/admin/ops/stats');
  },
  cleanupOrphanUploads() {
    return apiRequest('/api/admin/ops/cleanup-uploads', { method: 'POST' });
  },

  // 临时起意做客申请
  getPendingDropInCount() {
    return apiRequest('/api/admin/drop-ins/pending-count', { silent: true });
  },
  listDropIns() {
    return apiRequest('/api/admin/drop-ins');
  },
  reviewDropIn(id, data) {
    return apiRequest(`/api/admin/drop-ins/${id}/review`, { method: 'POST', body: data });
  },
  deleteDropIn(id) {
    return apiRequest(`/api/admin/drop-ins/${id}`, { method: 'DELETE' });
  },
};
