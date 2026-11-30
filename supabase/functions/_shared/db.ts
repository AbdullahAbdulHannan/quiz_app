// Tiny PostgREST client for user and service calls. Runs on Deno and Node.
export type Env = Record<string, string | undefined>;
export type Fetch = typeof fetch;

export class RpcError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function defaultKey(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const key = JSON.parse(value)?.default;
    return typeof key === 'string' && key ? key : undefined;
  } catch {
    return undefined;
  }
}

async function callRpc(env: Env, f: Fetch, apikey: string | undefined, bearer: string | undefined, fn: string, args: Record<string, unknown>) {
  const base = env.SUPABASE_URL;
  if (!base || !apikey) throw new RpcError('Server is missing Supabase RPC configuration', 500);
  const headers: Record<string, string> = { apikey, 'content-type': 'application/json' };
  if (bearer) headers.authorization = 'Bearer ' + bearer;
  const res = await f(`${base}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(args),
  });
  const text = await res.text();
  const body = text ? safeJson(text) : null;
  if (!res.ok) throw new RpcError(String(body?.message || `Database call failed (${res.status})`), res.status);
  return body;
}

export function rpc(env: Env, f: Fetch, bearer: string, fn: string, args: Record<string, unknown> = {}) {
  if (!bearer) throw new RpcError('Sign in required', 401);
  const apikey = defaultKey(env.SUPABASE_PUBLISHABLE_KEYS) || env.SUPABASE_PUBLISHABLE_KEY
    || env.SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  return callRpc(env, f, apikey, bearer, fn, args);
}

export function serviceRpc(env: Env, f: Fetch, fn: string, args: Record<string, unknown> = {}) {
  const secret = defaultKey(env.SUPABASE_SECRET_KEYS) || env.SUPABASE_SECRET_KEY;
  if (secret) return callRpc(env, f, secret, undefined, fn, args);
  const legacy = env.SUPABASE_SERVICE_ROLE_KEY;
  return callRpc(env, f, legacy, legacy, fn, args);
}

function safeJson(t: string) {
  try {
    return JSON.parse(t);
  } catch {
    return { message: t.slice(0, 200) };
  }
}

export const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
};

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });

export const serve = (handler: (req: Request, env: Env, f: Fetch) => Promise<Response>) => {
  const D = (globalThis as any).Deno;
  if (D?.serve) D.serve((req: Request) => handler(req, D.env.toObject(), fetch));
};
