// Almacenamiento de token estrictamente en memoria (nunca en localStorage/sessionStorage)
let memoryToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  const res = await fetch(input, { ...init, headers });
  if (res.status === 401 && !input.startsWith('/api/auth/login') && !input.startsWith('/api/auth/setup')) {
    if (unauthorizedHandler) {
      unauthorizedHandler();
    }
  }
  return res;
}

export async function apiJson<T>(input: string, init: RequestInit = {}): Promise<T> {
  const res = await apiFetch(input, init);
  const raw = await res.text();
  let data: unknown = {};
  try {
    data = raw ? JSON.parse(raw) : {};
  } catch {
    throw new Error(`Respuesta no válida del servidor (${res.status})`);
  }
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || 'Error en la petición');
  }
  return data as T;
}
