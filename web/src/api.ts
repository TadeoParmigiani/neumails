export interface User {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'operator';
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

let csrfToken: string | undefined;
export function setCsrfToken(t: string | undefined) {
  csrfToken = t;
}

export async function api<T = unknown>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (csrfToken && method !== 'GET') headers['x-csrf-token'] = csrfToken;
  const res = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && url !== '/api/auth/me' && url !== '/api/auth/login') {
      window.dispatchEvent(new Event('session-expired'));
    }
    throw new ApiError(res.status, data.error ?? `Error ${res.status}`, data.code);
  }
  return data as T;
}

/** Token de un enlace de invitación o recuperación (va en el fragmento #t=…). */
export function tokenFromHash(): string {
  return new URLSearchParams(window.location.hash.slice(1)).get('t') ?? '';
}
