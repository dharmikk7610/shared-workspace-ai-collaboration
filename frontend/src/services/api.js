import axios from 'axios';

export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
export const COLLAB_URL = import.meta.env.VITE_COLLAB_URL || 'ws://localhost:1234';

const TOKEN_KEY = 'sw_token';
export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export const api = axios.create({ baseURL: API_URL, timeout: 20000 });

api.interceptors.request.use((config) => {
  const token = tokenStore.get();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => (onUnauthorized = fn);

api.interceptors.response.use(
  (res) => res,
  (error) => {
    const url = error.config?.url || '';
    if (error.response?.status === 401 && !url.includes('/auth/login') && !url.includes('/auth/register')) {
      onUnauthorized();
    }
    return Promise.reject(error);
  },
);

/** Human-readable message from an axios error. */
export function errorMessage(err, fallback = 'Something went wrong') {
  if (err?.response?.data?.message) return err.response.data.message;
  if (err?.code === 'ERR_NETWORK') return 'Cannot reach the server. Is the backend running?';
  if (err?.code === 'ECONNABORTED') return 'The request timed out';
  return err?.message || fallback;
}

// ------------------------------------------------------------------ endpoints
export const authApi = {
  register: (data) => api.post('/auth/register', data).then((r) => r.data),
  login: (data) => api.post('/auth/login', data).then((r) => r.data),
  me: () => api.get('/auth/me').then((r) => r.data.user),
  updateMe: (data) => api.put('/auth/me', data).then((r) => r.data.user),
  changePassword: (data) => api.put('/auth/password', data).then((r) => r.data),
};

export const workspaceApi = {
  list: () => api.get('/workspaces').then((r) => r.data),
  get: (id) => api.get(`/workspaces/${id}`).then((r) => r.data),
  create: (data) => api.post('/workspaces', data).then((r) => r.data),
  update: (id, data) => api.put(`/workspaces/${id}`, data).then((r) => r.data),
  remove: (id) => api.delete(`/workspaces/${id}`),
  members: (id) => api.get(`/workspaces/${id}/members`).then((r) => r.data),
  addMember: (id, data) => api.post(`/workspaces/${id}/members`, data).then((r) => r.data),
  updateMember: (id, memberId, data) => api.put(`/workspaces/${id}/members/${memberId}`, data).then((r) => r.data),
  removeMember: (id, memberId) => api.delete(`/workspaces/${id}/members/${memberId}`),
};

export const documentApi = {
  dashboard: () => api.get('/documents/dashboard').then((r) => r.data),
  list: (workspaceId) => api.get(`/documents/workspace/${workspaceId}`).then((r) => r.data),
  get: (id) => api.get(`/documents/${id}`).then((r) => r.data),
  create: (data) => api.post('/documents', data).then((r) => r.data),
  update: (id, data) => api.put(`/documents/${id}`, data).then((r) => r.data),
  remove: (id) => api.delete(`/documents/${id}`),
};

export const aiApi = {
  rewrite: (data) => api.post('/ai/rewrite', data).then((r) => r.data),
  proposals: (documentId) => api.get(`/ai/proposals/${documentId}`).then((r) => r.data),
  apply: (id, data = {}) => api.post(`/ai/proposals/${id}/apply`, data).then((r) => r.data),
  reject: (id) => api.post(`/ai/proposals/${id}/reject`).then((r) => r.data),
};
