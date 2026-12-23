import { env } from '@/config/env';

export class ForefeltApiError extends Error {
  constructor(
    message: string,
    readonly code = 'api_error',
    readonly status = 0,
  ) {
    super(message);
    this.name = 'ForefeltApiError';
  }
}

type RequestOptions = {
  method?: 'GET' | 'POST';
  body?: unknown;
  authorization?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
};

function isApiErrorBody(value: unknown): value is { code: string; message: string; requestId: string } {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === 'string' &&
    typeof candidate.message === 'string' &&
    typeof candidate.requestId === 'string'
  );
}

export async function forefeltRequest<T>(path: `/v1/${string}`, options: RequestOptions = {}) {
  if (!env.apiBaseUrl) {
    throw new ForefeltApiError(
      'The Forefelt service is not configured.',
      'not_configured',
    );
  }

  if (options.signal?.aborted) {
    throw new ForefeltApiError('The request was cancelled.', 'cancelled');
  }

  const controller = new AbortController();
  let timedOut = false;
  const onCallerAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onCallerAbort, { once: true });

  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs ?? 12_000);

  try {
    const headers = new Headers();
    if (options.body !== undefined) headers.set('Content-Type', 'application/json');
    if (options.authorization) headers.set('Authorization', options.authorization);

    const response = await fetch(`${env.apiBaseUrl}${path}`, {
      method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    });

    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      if (isApiErrorBody(body)) throw new ForefeltApiError(body.message, body.code, response.status);
      throw new ForefeltApiError('Forefelt could not complete that request.', 'api_error', response.status);
    }
    return body as T;
  } catch (error) {
    if (error instanceof ForefeltApiError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      if (timedOut) {
        throw new ForefeltApiError('The Forefelt service took too long to respond.', 'timeout');
      }
      throw new ForefeltApiError('The request was cancelled.', 'cancelled');
    }
    throw new ForefeltApiError('The Forefelt service is unreachable.', 'network_error');
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', onCallerAbort);
  }
}
