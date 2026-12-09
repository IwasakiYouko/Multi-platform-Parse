export class ApiError extends Error {
  status: number;
  code?: string;
  payload?: Record<string, unknown>;

  constructor(message: string, status: number, code?: string, payload?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

let csrfToken = '';
let onUnauthorized: (() => void) | null = null;

export function setCsrfToken(token: string) {
  csrfToken = token || '';
}

export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = { ...(options.headers || {}) };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (method !== 'GET' && csrfToken) {
    headers['X-CSRF-Token'] = csrfToken;
  }
  const res = await fetch(path, {
    method,
    headers,
    credentials: 'same-origin',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  let data: Record<string, unknown> | null = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  }

  if (!res.ok) {
    if (res.status === 401 && path !== '/api/login' && path !== '/api/me') {
      onUnauthorized?.();
    }
    const msg = (data && typeof data.error === 'string' && data.error) || `请求失败 (HTTP ${res.status})`;
    const code = data && typeof data.code === 'string' ? data.code : undefined;
    throw new ApiError(msg, res.status, code, data || undefined);
  }
  return data as T;
}
