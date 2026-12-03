// Almacenamiento de token estrictamente en memoria (nunca en localStorage/sessionStorage)
let memoryToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;
const blobUrlCache = new Map<string, string>();
const blobInflight = new Map<string, Promise<string>>();

export function setAuthToken(token: string | null) {
  memoryToken = token;
  if (!token) {
    clearAuthFileCache();
  }
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function clearAuthFileCache() {
  for (const blobUrl of blobUrlCache.values()) {
    URL.revokeObjectURL(blobUrl);
  }
  blobUrlCache.clear();
  blobInflight.clear();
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

export async function fetchAuthenticatedBlobUrl(url: string): Promise<string> {
  if (!url) return '';
  if (url.startsWith('blob:') || url.startsWith('data:')) {
    return url;
  }
  const cached = blobUrlCache.get(url);
  if (cached) return cached;

  const existing = blobInflight.get(url);
  if (existing) return existing;

  const task = (async () => {
    const res = await apiFetch(url);
    if (!res.ok) {
      throw new Error(`No se pudo cargar el archivo (${res.status})`);
    }
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    blobUrlCache.set(url, objUrl);
    return objUrl;
  })().finally(() => {
    blobInflight.delete(url);
  });

  blobInflight.set(url, task);
  return task;
}

export async function downloadAuthenticatedFile(url: string, filename?: string | null) {
  const downloadUrl = url.startsWith('/api/files/')
    ? `${url}${url.includes('?') ? '&' : '?'}download=1`
    : url;
  const res = await apiFetch(downloadUrl);
  if (!res.ok) {
    throw new Error('No se pudo descargar el archivo');
  }
  const cd = res.headers.get('Content-Disposition') || '';
  const match = /filename="?([^";\r\n]+)"?/i.exec(cd);
  const resolvedName = (filename && filename.trim()) || match?.[1] || 'documento';

  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = resolvedName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
}
