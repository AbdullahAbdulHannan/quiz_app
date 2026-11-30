// A local stand-in for Supabase, built on the real migrations (PGlite). It speaks just enough GoTrue
// (sign up, sign in, refresh, verify code, recover, update password) and PostgREST (rpc calls) for supabase-js,
// so the app and the Edge Functions can be exercised without a Supabase project.
// Test double only: never use it for real data.
import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { makeDb, rpc, describeFn } from './harness.mjs';

const JWT_SECRET = 'test-jwt-secret-test-jwt-secret-1234';
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
export function signJwt(claims, ttl = 3600) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iat: now, exp: now + ttl, ...claims })}`;
  return `${body}.${crypto.createHmac('sha256', JWT_SECRET).update(body).digest('base64url')}`;
}
function verifyJwt(token) {
  const [h, p, sig] = String(token || '').split('.');
  if (!sig) return null;
  const want = crypto.createHmac('sha256', JWT_SECRET).update(`${h}.${p}`).digest('base64url');
  if (want.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
  const c = JSON.parse(Buffer.from(p, 'base64url').toString());
  return c.exp && c.exp < Date.now() / 1000 ? null : c;
}
const hashPw = (pw) => { const salt = crypto.randomBytes(8).toString('hex'); return `${salt}:${crypto.scryptSync(pw, salt, 32).toString('hex')}`; };
const checkPw = (pw, stored) => { const [salt, h] = stored.split(':'); return crypto.scryptSync(pw, salt, 32).toString('hex') === h; };

export async function startFakeSupabase({ port = 54321, seed = false, confirmEmail = false } = {}) {
  const db = await makeDb({ seed });
  const passwords = new Map(); // user id -> hash
  const refresh = new Map(); // refresh token -> user id
  const codes = new Map(); // email -> { code, type }
  const inbox = []; // what Supabase would have emailed (test visibility)
  const anonKey = signJwt({ role: 'anon', iss: 'fake-supabase' }, 10 * 365 * 86400);
  const serviceKey = signJwt({ role: 'service_role', iss: 'fake-supabase' }, 10 * 365 * 86400);

  const userJson = (u) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, user_metadata: u.raw_user_meta_data ?? {}, app_metadata: {}, created_at: u.created_at, email_confirmed_at: u.created_at });
  const sessionFor = async (id) => {
    const u = (await db.query('select * from auth.users where id = $1', [id])).rows[0];
    const rt = crypto.randomBytes(12).toString('hex');
    refresh.set(rt, id);
    return { access_token: signJwt({ sub: id, role: 'authenticated', aud: 'authenticated', email: u.email }), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: rt, user: userJson(u) };
  };
  const findUser = async (email) => (await db.query('select * from auth.users where lower(email) = lower($1)', [email || ''])).rows[0];
  const sendCode = (email, type) => { const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0'); codes.set(email.toLowerCase(), { code, type }); inbox.push({ email, type, code }); };
  const gotrueErr = (res, status, error_code, msg) => json(res, status, { code: status, error_code, msg });

  const json = (res, status, body) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(body === undefined ? '' : JSON.stringify(body)); };
  const readBody = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { try { r(b ? JSON.parse(b) : {}); } catch { r({}); } }); });

  const server = http.createServer(async (req, res) => {
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', 'authorization, apikey, content-type, x-client-info, x-supabase-api-version, accept-profile, content-profile, prefer, x-test');
    res.setHeader('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') return json(res, 204);
    const url = new URL(req.url, 'http://x');
    const bearer = (req.headers.authorization || '').replace(/^Bearer /, '');
    try {
      // ---------------------------------------------------------------- GoTrue
      if (url.pathname === '/auth/v1/signup' && req.method === 'POST') {
        const { email, password, data } = await readBody(req);
        if (!/^\S+@\S+\.\S+$/.test(email || '')) return gotrueErr(res, 400, 'validation_failed', 'Unable to validate email address: invalid format');
        if (!password || password.length < 6) return gotrueErr(res, 422, 'weak_password', 'Password should be at least 6 characters.');
        if (await findUser(email)) return gotrueErr(res, 422, 'user_already_exists', 'User already registered');
        const id = (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id', [email, JSON.stringify(data ?? {})])).rows[0].id;
        passwords.set(id, hashPw(password));
        if (confirmEmail) {
          sendCode(email, 'signup');
          const u = (await db.query('select * from auth.users where id=$1', [id])).rows[0];
          return json(res, 200, { ...userJson(u), email_confirmed_at: null });
        }
        return json(res, 200, await sessionFor(id));
      }
      if (url.pathname === '/auth/v1/token' && req.method === 'POST') {
        const body = await readBody(req);
        if (url.searchParams.get('grant_type') === 'password') {
          const u = await findUser(body.email);
          if (!u || !checkPw(body.password || '', passwords.get(u.id) || 'x:y')) return gotrueErr(res, 400, 'invalid_credentials', 'Invalid login credentials');
          return json(res, 200, await sessionFor(u.id));
        }
        if (url.searchParams.get('grant_type') === 'refresh_token') {
          const id = refresh.get(body.refresh_token);
          if (!id) return gotrueErr(res, 400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
          refresh.delete(body.refresh_token);
          return json(res, 200, await sessionFor(id));
        }
      }
      if (url.pathname === '/auth/v1/user') {
        const c = verifyJwt(bearer);
        if (!c?.sub) return gotrueErr(res, 401, 'bad_jwt', 'invalid JWT');
        const u = (await db.query('select * from auth.users where id = $1', [c.sub])).rows[0];
        if (!u) return gotrueErr(res, 403, 'user_not_found', 'User from sub claim in JWT does not exist');
        if (req.method === 'PUT') {
          const body = await readBody(req);
          if (body.password) {
            if (body.password.length < 6) return gotrueErr(res, 422, 'weak_password', 'Password should be at least 6 characters.');
            passwords.set(u.id, hashPw(body.password));
          }
        }
        return json(res, 200, userJson(u));
      }
      if (url.pathname === '/auth/v1/recover' && req.method === 'POST') {
        const { email } = await readBody(req);
        if (await findUser(email)) sendCode(email, 'recovery');
        return json(res, 200, {});
      }
      if (url.pathname === '/auth/v1/verify' && req.method === 'POST') {
        const { email, token, type } = await readBody(req);
        const entry = codes.get(String(email || '').toLowerCase());
        const u = await findUser(email);
        if (!entry || !u || entry.code !== String(token) || (type === 'recovery') !== (entry.type === 'recovery'))
          return gotrueErr(res, 403, 'otp_expired', 'Token has expired or is invalid');
        codes.delete(email.toLowerCase());
        return json(res, 200, await sessionFor(u.id));
      }
      if (url.pathname === '/auth/v1/logout') return json(res, 204);

      // ---------------------------------------------------------------- PostgREST: rpc only
      const m = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_0-9]+)$/);
      if (m && req.method === 'POST') {
        const claims = verifyJwt(bearer) || verifyJwt(req.headers.apikey);
        if (!claims) return json(res, 401, { code: 'PGRST301', message: 'JWT invalid', details: null, hint: null });
        const who = claims.role === 'service_role' ? 'service' : claims.role === 'authenticated' && claims.sub ? claims.sub : 'anon';
        const args = await readBody(req);
        let info;
        try { info = await describeFn(db, m[1]); } catch { return json(res, 404, { code: 'PGRST202', message: `Could not find the function public.${m[1]} in the schema cache`, details: null, hint: null }); }
        try {
          const value = await rpc(db, who, m[1], args);
          return info.ret === 'void' ? json(res, 204) : json(res, 200, value);
        } catch (e) {
          const status = e.code === '42501' ? (who === 'anon' ? 401 : 403) : e.code === '28000' ? 403 : 400;
          return json(res, status, { code: e.code, message: e.message, details: e.detail ?? null, hint: e.hint ?? null });
        }
      }

      // ---------------------------------------------------------------- test helpers
      if (url.pathname === '/__inbox') return json(res, 200, inbox.filter((x) => !url.searchParams.get('email') || x.email === url.searchParams.get('email')));
      if (url.pathname === '/__sql' && req.method === 'POST' && req.headers['x-test']) {
        const { sql, params } = await readBody(req);
        try { return json(res, 200, (await db.query(sql, params ?? [])).rows); } catch (e) { return json(res, 400, { message: e.message }); }
      }
      return json(res, 404, { message: 'not found' });
    } catch (e) {
      console.error('fake-supabase error', e);
      return json(res, 500, { message: String(e.message) });
    }
  });
  await new Promise((r) => server.listen(port, r));
  const actual = server.address().port;
  return { server, db, url: `http://localhost:${actual}`, anonKey, serviceKey, inbox, close: () => new Promise((r) => server.close(r)) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const s = await startFakeSupabase({ port: Number(process.env.PORT || 54321), seed: true, confirmEmail: process.env.CONFIRM_EMAIL === '1' });
  console.log(`fake Supabase on ${s.url}\nanon key: ${s.anonKey}`);
}
