import type { ClientView } from './types';

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  /** existing: the proposal that a new one repeats, or null when this person may not open it. */
  constructor(message: string, readonly status: number, readonly reference?: string, readonly existing?: string | null) {
    super(message);
  }
}

/** Keys of requests that got no clear answer. They may have worked, so sending the same one again must not do it twice. */
const unanswered = new Map<string, string>();
const fingerprint = (path: string, body?: object) =>
  path + JSON.stringify(body instanceof FormData ? [...body].map(([k, v]) => (v instanceof File ? [k, v.name, v.size, v.lastModified] : [k, v])) : body);

async function send(method: string, path: string, body?: object, token = '') {
  const isForm = body instanceof FormData;
  const request = fingerprint(path, body);
  const key = unanswered.get(request) ?? crypto.randomUUID();
  if (method === 'POST') unanswered.set(request, key);
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(method === 'POST' ? { 'Idempotency-Key': key } : {}),
        ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
      },
      body: isForm ? body : body && JSON.stringify(body),
    });
  } catch {
    throw new ApiError('The server could not be reached. Check your connection and try again.', 0);
  }
  if (res.status < 500) unanswered.delete(request);
  if (res.ok) return res;
  const problem = await res.json().catch(() => ({}));
  const fallback = res.status === 413 ? 'That file is too large. Files can be up to 4 MB.' : `The server returned an error (${res.status}). Try again.`;
  throw new ApiError(problem.message ?? fallback, res.status, problem.reference, problem.existing);
}

// ---- the signed-in session. The API talks to Supabase; the browser only keeps the tokens.

const SESSION = 'koya-session';
interface Session {
  access_token: string;
  refresh_token: string;
  expires_at: number;
}
const saved = (): Session | null => JSON.parse(localStorage.getItem(SESSION) ?? 'null');

async function start(path: string, body: object, as = '') {
  const { access_token, refresh_token, expires_in } = await (await send('POST', path, body, as)).json();
  const session: Session = { access_token, refresh_token, expires_at: Date.now() + expires_in * 1000 };
  localStorage.setItem(SESSION, JSON.stringify(session));
  return access_token as string;
}

function forget() {
  localStorage.removeItem(SESSION);
  window.dispatchEvent(new Event('storage')); // browsers only tell the other tabs
}

const current = () => {
  const session = saved();
  if (!session) return '';
  return session.expires_at - Date.now() > 60_000 ? session.access_token : null;
};

/** The access token, renewed when it is about to run out. Empty when signed out. */
async function token(): Promise<string> {
  // A refresh token works once, so one request in one tab renews it and the rest wait for the result.
  return current() ?? navigator.locks.request(SESSION, async () => {
    const renewed = current();
    if (renewed !== null) return renewed;
    try {
      return await start('/auth/refresh', { refresh_token: saved()!.refresh_token });
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 401) throw e;
      forget();
      return '';
    }
  });
}

export const signIn = (email: string, password: string) => start('/auth/login', { email, password });

/** The old session ends with the old password, so this keeps the new one. */
export const changePassword = async (current: string, password: string) => start('/me/password', { current, password }, await token());

export async function signOut() {
  const ending = await token().catch(() => '');
  forget();
  if (ending) await send('POST', '/auth/logout', undefined, ending).catch(() => {}); // this browser is signed out either way
}

/** Runs when the session ends, in this tab or another. Returns a function that stops listening. */
export function onSignedOut(then: () => void) {
  const check = () => void (saved() || then());
  window.addEventListener('storage', check);
  return () => window.removeEventListener('storage', check);
}

const call = async (method: string, path: string, body?: object) => send(method, path, body, await token());

const json = async <T>(method: string, path: string, body?: object): Promise<T> => (await call(method, path, body)).json();

let ahead: { path: string; answer: Promise<unknown> } | null = null;

/** Asks for a page's data before the page is there to ask. The page gets this answer when it does, once. */
export function askAhead(path: string) {
  ahead = { path, answer: json('GET', path) };
  ahead.answer.catch(() => {}); // the page shows what went wrong
}

export const api = {
  get: <T>(path: string) => {
    const early = ahead?.path === path ? (ahead.answer as Promise<T>) : null;
    ahead = null; // anything asked for after this has to be fresh
    return early ?? json<T>('GET', path);
  },
  post: <T>(path: string, body?: object) => json<T>('POST', path, body),
  put: <T>(path: string, body: object) => json<T>('PUT', path, body),
  patch: <T>(path: string, body: object) => json<T>('PATCH', path, body),
  delete: <T>(path: string) => json<T>('DELETE', path),
  file: async (path: string) => (await call('GET', path)).blob(),
  upload: async <T>(path: string, file: File) => {
    if (file.size > 4 * 1024 * 1024) throw new ApiError(`${file.name} is too large. Files can be up to 4 MB.`, 413);
    const form = new FormData();
    form.append('file', file);
    return json<T>('POST', path, form);
  },
};

/** Saves a file on this computer. */
export function keep(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
const pdfName = (company: string) => `${company.trim()} proposal.pdf`;
export const download = async (path: string, name: string) => keep(await api.file(path), name);
export const downloadPdf = (p: { id: string; company_name: string }) => download(`/proposals/${p.id}/pdf`, pdfName(p.company_name));

/** A client's private page. Nobody is signed in there: the password goes where a session would. */
export function clientLink(token: string, password: string) {
  const ask = (method: string, what = '', body?: object) =>
    // Only letters and digits count, and a long dash typed by a phone could not be sent
    send(method, `/public/${encodeURIComponent(token)}${what}`, body, password.replace(/[^a-z\d]/gi, ''));
  return {
    open: async (): Promise<ClientView> => (await ask('GET')).json(),
    approve: async (answer: { name: string; edition: string }): Promise<ClientView> => (await ask('POST', '/approve', answer)).json(),
    requestChange: async (answer: { name: string; edition: string; request: string }): Promise<ClientView> => (await ask('POST', '/request-change', answer)).json(),
    reject: async (answer: { name: string; edition: string; reason: string }): Promise<ClientView> => (await ask('POST', '/reject', answer)).json(),
    pdf: async (company: string) => keep(await (await ask('GET', '/pdf')).blob(), pdfName(company)),
  };
}

export const errorText = (error: unknown) => {
  if (!(error instanceof Error)) return 'Something went wrong. Try again.';
  const reference = error instanceof ApiError && error.reference && !error.message.includes(error.reference) ? ` Reference: ${error.reference}` : '';
  return error.message + reference;
};
