export class ApiError extends Error {
  constructor(
    public code: string,
    public status: number,
    /** Extra fields from the error response, e.g. { suggestion } for name_taken. */
    public data: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? 'network', res.status, data);
  return data as T;
}

export interface Me {
  id: string;
  displayName: string | null;
  locale: string;
  needsName: boolean;
}
