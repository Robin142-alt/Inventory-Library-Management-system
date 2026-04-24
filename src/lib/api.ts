const fallbackHost = 'localhost';
const TOKEN_STORAGE_KEY = 'stclares.auth.token';

function resolveHost() {
  if (typeof window === 'undefined') return fallbackHost;
  if (window.location.protocol === 'file:') return fallbackHost;
  return window.location.hostname || fallbackHost;
}

function resolveProtocol() {
  if (typeof window === 'undefined') return 'http:';
  return window.location.protocol === 'file:' ? 'http:' : window.location.protocol;
}

export const API = `${resolveProtocol()}//${resolveHost()}:4000/api`;

export function apiPath(path: string) {
  return `${API}${path.startsWith('/') ? path : `/${path}`}`;
}

export function getAuthToken() {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(TOKEN_STORAGE_KEY) || '';
}

export function setAuthToken(token: string) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
}

export function clearAuthToken() {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(TOKEN_STORAGE_KEY);
}

function buildHeaders(init?: RequestInit) {
  const headers = new Headers(init?.headers || {});
  const token = getAuthToken();

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  return headers;
}

export async function apiFetch(path: string, init?: RequestInit) {
  const response = await fetch(apiPath(path), {
    ...init,
    headers: buildHeaders(init)
  });

  if (response.status === 401 && typeof window !== 'undefined') {
    clearAuthToken();
    window.dispatchEvent(new CustomEvent('stclares:unauthorized'));
  }

  return response;
}

function filenameFromDisposition(value: string | null, fallbackName: string) {
  if (!value) return fallbackName;
  const match = /filename="?([^"]+)"?/i.exec(value);
  return match?.[1] || fallbackName;
}

export async function downloadFromApi(path: string, fallbackName: string) {
  const response = await apiFetch(path);
  if (!response.ok) {
    let message = 'Download failed';
    try {
      const data = await response.json();
      message = data?.error || message;
    } catch {
      // ignore JSON parse failure on download responses
    }
    throw new Error(message);
  }

  const blob = await response.blob();
  const filename = filenameFromDisposition(response.headers.get('Content-Disposition'), fallbackName);
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(url);
}

export function hasPermission(user: any, permission: string) {
  const permissions = Array.isArray(user?.permissions) ? user.permissions : [];
  return permissions.includes('*') || permissions.includes(permission);
}

export function hasAnyPermission(user: any, permissions: string[]) {
  return permissions.some((permission) => hasPermission(user, permission));
}
