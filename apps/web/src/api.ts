export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Array<{ path: string; message: string }>,
  ) {
    super(message);
  }
}

let activeOrgId: string | null = null;
export function setActiveOrg(id: string | null): void {
  activeOrgId = id;
}
export function getActiveOrg(): string | null {
  return activeOrgId;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (activeOrgId) headers['x-org-id'] = activeOrgId;
  const res = await fetch(`/api/v1${path}`, {
    method,
    credentials: 'include',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = data?.error ?? {};
    throw new ApiError(res.status, err.code ?? 'error', err.message ?? res.statusText, err.fields);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
  async download(path: string): Promise<{ content: string; digestVerified: string | null }> {
    const headers: Record<string, string> = {};
    if (activeOrgId) headers['x-org-id'] = activeOrgId;
    const res = await fetch(`/api/v1${path}`, { credentials: 'include', headers });
    if (!res.ok) throw new ApiError(res.status, 'download_failed', res.statusText);
    return { content: await res.text(), digestVerified: res.headers.get('x-digest-verified') };
  },
};
