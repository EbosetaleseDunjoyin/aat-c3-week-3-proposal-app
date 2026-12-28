import { createClient } from '@supabase/supabase-js';

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/$/, '');

/** Used only to sign in. All data comes from the API. */
export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://localhost',
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'missing',
);

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly reference?: string) {
    super(message);
  }
}

async function call(method: string, path: string, body?: object) {
  const { data } = await supabase.auth.getSession();
  const isForm = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: {
        Authorization: `Bearer ${data.session?.access_token ?? ''}`,
        ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
      },
      body: isForm ? body : body && JSON.stringify(body),
    });
  } catch {
    throw new ApiError('The server could not be reached. Check your connection and try again.', 0);
  }
  if (res.ok) return res;
  const problem = await res.json().catch(() => ({}));
  const fallback = res.status === 413 ? 'That file is too large. Files can be up to 4 MB.' : `The server returned an error (${res.status}). Try again.`;
  throw new ApiError(problem.message ?? fallback, res.status, problem.reference);
}

const json = async <T>(method: string, path: string, body?: object): Promise<T> => (await call(method, path, body)).json();

export const api = {
  get: <T>(path: string) => json<T>('GET', path),
  post: <T>(path: string, body?: object) => json<T>('POST', path, body),
  put: <T>(path: string, body: object) => json<T>('PUT', path, body),
  patch: <T>(path: string, body: object) => json<T>('PATCH', path, body),
  delete: <T>(path: string) => json<T>('DELETE', path),
  file: async (path: string) => (await call('GET', path)).blob(),
};

export const errorText = (error: unknown) => {
  if (!(error instanceof Error)) return 'Something went wrong. Try again.';
  const reference = error instanceof ApiError && error.reference && !error.message.includes(error.reference) ? ` Reference: ${error.reference}` : '';
  return error.message + reference;
};
