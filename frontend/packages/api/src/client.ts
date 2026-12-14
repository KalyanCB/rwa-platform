import { normalizeError } from './errors';

export interface ApiClientConfig {
  baseUrl: string;
  getAccessToken?: () => string | null;
  onUnauthorized?: () => void;
}

export interface RequestOptions {
  params?: Record<string, string | number | boolean | undefined | null>;
  signal?: AbortSignal;
}

export class ApiClient {
  constructor(private readonly config: ApiClientConfig) {}

  get<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>('GET', path, undefined, options);
  }

  post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>('POST', path, body, options);
  }

  patch<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>('PATCH', path, body, options);
  }

  put<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>('PUT', path, body, options);
  }

  del<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>('DELETE', path, undefined, options);
  }

  /** Multipart upload — the browser sets the Content-Type (boundary) itself. */
  async upload<T>(path: string, formData: FormData, options?: RequestOptions): Promise<T> {
    const token = this.config.getAccessToken?.();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
    const response = await fetch(this.buildUrl(path, options?.params), {
      method: 'POST', headers, body: formData, signal: options?.signal,
    });
    if (response.status === 401) this.config.onUnauthorized?.();
    if (!response.ok) {
      let errorBody: unknown = null;
      try { errorBody = await response.json(); } catch { errorBody = null; }
      throw normalizeError(response.status, errorBody);
    }
    return (await response.json()) as T;
  }

  /** Authenticated binary fetch — for rendering protected images via an object URL. */
  async getBlob(path: string, options?: RequestOptions): Promise<Blob> {
    const token = this.config.getAccessToken?.();
    const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
    const response = await fetch(this.buildUrl(path, options?.params), { headers, signal: options?.signal });
    if (response.status === 401) this.config.onUnauthorized?.();
    if (!response.ok) throw normalizeError(response.status, null);
    return response.blob();
  }

  private buildUrl(path: string, params?: RequestOptions['params']): string {
    const base = this.config.baseUrl.replace(/\/$/, '');
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const origin =
      typeof window !== 'undefined' && window.location
        ? window.location.origin
        : 'http://localhost';
    const url = new URL(`${base}${normalizedPath}`, origin);
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null) {
          url.searchParams.set(key, String(value));
        }
      }
    }
    return url.toString();
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    options?: RequestOptions,
  ): Promise<T> {
    const token = this.config.getAccessToken?.();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };

    const response = await fetch(this.buildUrl(path, options?.params), {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: options?.signal,
    });

    if (response.status === 401) {
      this.config.onUnauthorized?.();
    }

    if (!response.ok) {
      let errorBody: unknown = null;
      try {
        errorBody = await response.json();
      } catch {
        errorBody = null;
      }
      throw normalizeError(response.status, errorBody);
    }

    if (response.status === 204) {
      return undefined as T;
    }
    return (await response.json()) as T;
  }
}

export function createApiClient(config: ApiClientConfig): ApiClient {
  return new ApiClient(config);
}
