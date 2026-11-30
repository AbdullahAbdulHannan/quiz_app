// Runs the real Edge Function handlers (Node 22 strips the TypeScript types) against the real database logic
// through the local Supabase stand-in, with Creem and Resend replaced by fakes.
import crypto from 'node:crypto';
import { startFakeSupabase } from './fake-supabase.mjs';
import { handle as checkout } from '../functions/creem-checkout/index.ts';
import { handle as webhook } from '../functions/creem-webhook/index.ts';
import { handle as notify } from '../functions/send-notifications/index.ts';
import { handle as pushFn } from '../functions/send-push/index.ts';

let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log('FAIL', m)); };

const S = await startFakeSupabase({ port: 0, seed: true });
const sql = async (q, p) => (await fetch(S.url + '/__sql', { method: 'POST', headers: { 'content-type': 'application/json', 'x-test': '1' }, body: JSON.stringify({ sql: q, params: p }) })).json();
const env = { SUPABASE_URL: S.url, SUPABASE_ANON_KEY: S.anonKey, SUPABASE_SERVICE_ROLE_KEY: S.serviceKey, CREEM_API_KEY: 'ck', CREEM_WEBHOOK_SECRET: 'whsec', PAYMENT_RETURN_URL: 'https://x/done', CRON_SECRET: 'cron', RESEND_API_KEY: 'rk', EMAIL_FROM: 'QH <a@b.co>' };

const calls = [];
let creemOk = true, resendOk = true;
const fakeFetch = async (url, init) => {
  if (String(url).startsWith(S.url)) return fetch(url, init);
  calls.push({ url: String(url), init });
  if (String(url).includes('/v1/checkouts')) return creemOk ? new Response(JSON.stringify({ id: 'ch_1', checkout_url: 'https://pay.example/ch_1' }), { status: 200 }) : new Response('{}', { status: 500 });
  if (String(url).includes('resend')) return new Response(resendOk ? '{"id":"e"}' : 'boom', { status: resendOk ? 200 : 500 });
  return new Response('{}', { status: 404 });
};

// sign up a player and book a session
const su = await (await fetch(S.url + '/auth/v1/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'p@x.co', password: 'secret12', data: { name: 'Pat' } }) })).json();
const tok = su.access_token;
const call = (fn, args, bearer = tok) => fetch(`${S.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: S.anonKey, authorization: 'Bearer ' + bearer }, body: JSON.stringify(args) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
const slots = (await call('session_slots', { p_minutes: 30, p_days: 7 })).body;
const first = (Array.isArray(slots) ? slots : slots.days?.flatMap((d) => d.slots) ?? slots.slots ?? []).find((s) => s.available !== false);
const startMs = first?.startMs ?? first?.start ?? first;
ok(startMs, 'found a slot');
const book = await call('book_session', { p_topic: 'Algebra', p_notes: '', p_minutes: 30, p_start_ms: startMs });
ok(book.status === 200 && book.body.id, 'booked');
const sid = book.body.id;

const req = (body, headers = {}) => new Request('http://f/', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

// --- checkout
let r = await checkout(req({ sessionId: sid }), env, fakeFetch);
ok(r.status === 401, 'checkout needs a token');
r = await checkout(req({ sessionId: sid }, { authorization: 'Bearer ' + tok }), env, fakeFetch);
ok(r.status === 400, 'checkout refused while card payments are off: ' + r.status);
await sql('update settings set card_enabled = true');
await sql("update settings set meeting_url = 'https://meet.google.com/tutor-room'");
await sql("update session_types set creem_product_id = 'prod_30' where minutes = 30");
r = await checkout(req({ sessionId: sid }, { authorization: 'Bearer ' + tok }), env, fakeFetch);
let b = await r.json();
ok(r.status === 200 && b.checkoutUrl === 'https://pay.example/ch_1' && b.orderId, 'checkout ok');
const sent = JSON.parse(calls.at(-1).init.body);
ok(sent.product_id === 'prod_30' && sent.request_id === `order-${b.orderId}` && sent.success_url === 'https://x/done' && sent.customer.email === 'p@x.co', 'creem payload');
ok(calls.at(-1).init.headers['x-api-key'] === 'ck', 'creem api key header');
const orderId = b.orderId;
creemOk = false;
r = await checkout(req({ sessionId: sid }, { authorization: 'Bearer ' + tok }), env, fakeFetch);
ok(r.status === 502, 'creem failure -> 502');
const rej = await sql("select count(*)::int n from orders where status = 'rejected' and method = 'card'");
ok(rej[0].n === 1, 'failed checkout order cancelled');
creemOk = true;
r = await checkout(req({ sessionId: 'x' }, { authorization: 'Bearer ' + tok }), env, fakeFetch);
ok(r.status === 400, 'bad session id');
r = await checkout(req({ sessionId: sid }, { authorization: 'Bearer ' + S.anonKey }), env, fakeFetch);
ok(r.status >= 400, 'anon key cannot start checkout: ' + r.status);

// --- webhook
const sign = (raw, secret = 'whsec') => crypto.createHmac('sha256', secret).update(raw).digest('hex');
const evt = (extra = {}) => JSON.stringify({ eventType: 'checkout.completed', object: { status: 'completed', request_id: `order-${orderId}`, metadata: { orderId: String(orderId) }, product: { id: 'prod_30' }, ...extra } });
let raw = evt();
r = await webhook(req(raw, { 'creem-signature': 'bad' }), env, fakeFetch);
ok(r.status === 401, 'bad signature rejected');
r = await webhook(req(raw, { 'creem-signature': sign(raw, 'other') }), env, fakeFetch);
ok(r.status === 401, 'wrong secret rejected');
raw = evt({ product: { id: 'prod_other' } });
r = await webhook(req(raw, { 'creem-signature': sign(raw) }), env, fakeFetch);
let st = await sql('select status from orders where id = $1', [orderId]);
ok(r.status === 200 && st[0].status !== 'paid', 'wrong product does not pay');
raw = evt({ status: 'pending' });
r = await webhook(req(raw, { 'creem-signature': sign(raw) }), env, fakeFetch);
st = await sql('select status from orders where id = $1', [orderId]);
ok(st[0].status !== 'paid', 'incomplete checkout does not pay');
raw = evt();
r = await webhook(req(raw, { 'creem-signature': sign(raw) }), env, fakeFetch);
st = await sql('select o.status o, t.status t, t.meeting_link l from orders o join tutor_sessions t on t.id = o.session_id where o.id = $1', [orderId]);
ok(r.status === 200 && st[0].o === 'paid' && st[0].t === 'confirmed' && st[0].l, 'valid webhook confirms booking + link');
r = await webhook(req(raw, { 'creem-signature': sign(raw) }), env, fakeFetch);
ok(r.status === 200, 'replayed webhook is harmless');
r = await webhook(req('{not json', { 'creem-signature': sign('{not json') }), env, fakeFetch);
ok(r.status === 400, 'bad json');
r = await webhook(req(raw, { 'creem-signature': sign(raw) }), { ...env, CREEM_WEBHOOK_SECRET: '' }, fakeFetch);
ok(r.status === 503, 'unconfigured');
r = await webhook(req(raw, { 'creem-signature': sign(raw) }), { ...env, SUPABASE_SERVICE_ROLE_KEY: S.anonKey }, fakeFetch);
ok(r.status === 500, 'db refusal -> 500 so Creem retries');

// --- notifications
r = await notify(req('{}'), env, fakeFetch);
ok(r.status === 401, 'cron secret required');
const before = (await sql('select count(*)::int n from outbox where sent_at is null'))[0].n;
ok(before > 0, 'emails are queued');
resendOk = false;
r = await notify(req('{}', { 'x-cron-secret': 'cron' }), env, fakeFetch);
b = await r.json();
ok(r.status === 200 && b.sent === 0 && b.claimed === before, 'failed sends are not marked sent');
ok((await sql("select count(*)::int n from outbox where last_error is not null"))[0].n === before, 'error recorded');
resendOk = true;
r = await notify(req('{}', { 'x-cron-secret': 'cron' }), env, fakeFetch);
b = await r.json();
ok(b.sent === before, 'retry sends all');
ok((await sql('select count(*)::int n from outbox where sent_at is null'))[0].n === 0, 'outbox empty');
const mail = JSON.parse(calls.filter((c) => c.url.includes('resend')).at(-1).init.body);
ok(Array.isArray(mail.to) && mail.from === 'QH <a@b.co>' && mail.text, 'resend payload');
r = await notify(req('{}', { 'x-cron-secret': 'cron' }), { ...env, RESEND_API_KEY: '' }, fakeFetch);
ok(r.status === 503, 'email unconfigured');


// --- push
let expoMode = 'ok';
const expoCalls = [];
const pushFetch = async (url, init) => {
  if (String(url).startsWith('https://exp.host')) {
    const msgs = JSON.parse(init.body);
    expoCalls.push({ msgs, headers: init.headers });
    if (expoMode === 'down') return new Response('x', { status: 503 });
    return new Response(JSON.stringify({ data: msgs.map((m) => (expoMode === 'gone' && m.to.includes('dead') ? { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } } : { status: 'ok', id: 'r' })) }), { status: 200 });
  }
  return fakeFetch(url, init);
};
await call('register_push_token', { p_token: 'ExponentPushToken[live-phone]', p_platform: 'android' });
await call('register_push_token', { p_token: 'ExponentPushToken[dead-phone]', p_platform: 'ios' });
await sql("update profiles set role = 'admin'");
await sql('update contests set announced = true');
await sql('update settings set daily_push_hour = 30'); // keep the scheduler from adding its own messages here
const bc = await call('admin_send_broadcast', { p_title: 'Hello', p_body: 'World', p_audience: 'all' });
ok(bc.status === 200 && bc.body.devices === 2, 'broadcast queued through the REST API');
r = await pushFn(req('{}'), env, pushFetch);
ok(r.status === 401, 'push needs the cron secret');
expoMode = 'down';
r = await pushFn(req('{}', { 'x-cron-secret': 'cron' }), env, pushFetch);
b = await r.json();
ok(r.status === 200 && b.sent === 0 && b.failed === 2, 'Expo outage: messages stay queued');
expoMode = 'gone';
r = await pushFn(req('{}', { 'x-cron-secret': 'cron' }), { ...env, EXPO_ACCESS_TOKEN: 'tok' }, pushFetch);
b = await r.json();
ok(b.sent === 1 && b.dropped === 1, 'retry delivers; a dead device is dropped');
ok(expoCalls.at(-1).headers.authorization === 'Bearer tok', 'Expo access token is used when set');
const m0 = expoCalls.at(-1).msgs[0];
ok(m0.title === 'Hello' && m0.body === 'World' && m0.sound === 'default' && m0.channelId === 'default', 'Expo message shape');
ok((await sql("select count(*)::int n from push_tokens where token like '%dead%'"))[0].n === 0, 'dead token removed from the database');
r = await pushFn(req('{}', { 'x-cron-secret': 'cron' }), env, pushFetch);
b = await r.json();
ok(b.sent === 0 && b.failed === 0, 'nothing left to send');

console.log(fail ? `${fail} failed, ${pass} passed` : `all ${pass} passed`);
await S.close();
process.exit(fail ? 1 : 0);
