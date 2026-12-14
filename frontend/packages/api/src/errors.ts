export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function normalizeError(status: number, body: unknown): ApiError {
  let message = `Request failed (${status})`;
  if (body && typeof body === 'object' && 'detail' in body) {
    const detail = (body as { detail: unknown }).detail;
    if (typeof detail === 'string') {
      message = detail;
    } else if (Array.isArray(detail) && detail.length > 0) {
      // FastAPI validation error shape: [{ loc, msg, ... }]
      const first = detail[0] as { msg?: string };
      if (first?.msg) message = first.msg;
    }
  }
  return new ApiError(status, message, body);
}
