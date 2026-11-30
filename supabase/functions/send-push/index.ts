// Sends queued push notifications through Expo's push service. Run every minute (see supabase/optional/cron.sql).
// Deploy with --no-verify-jwt; it needs the x-cron-secret header.
// Secrets: CRON_SECRET (+ optional EXPO_ACCESS_TOKEN if you turned on "enhanced push security" in your Expo account)
import { json, serviceRpc, serve, type Env, type Fetch } from '../_shared/db.ts';

const EXPO = 'https://exp.host/--/api/v2/push/send';

type Msg = { id: number; token: string; title: string; body: string; data: Record<string, unknown> };

export async function handle(req: Request, env: Env, f: Fetch): Promise<Response> {
  if (!env.CRON_SECRET || req.headers.get('x-cron-secret') !== env.CRON_SECRET) return json(401, { error: 'Not allowed' });

  // 1. turn schedule-based events (contest reminders, results, session reminders, daily nudge) into queued messages
  const queued = await serviceRpc(env, f, 'queue_push_events');

  // 2. deliver in batches of up to 100 (Expo's limit per request)
  let sent = 0, failed = 0, dropped = 0;
  for (let round = 0; round < 5; round++) {
    const batch: Msg[] = await serviceRpc(env, f, 'claim_push', { p_limit: 100 });
    if (batch.length === 0) break;

    let tickets: { status: string; message?: string; details?: { error?: string } }[] = [];
    let requestError = '';
    try {
      const headers: Record<string, string> = { accept: 'application/json', 'content-type': 'application/json' };
      if (env.EXPO_ACCESS_TOKEN) headers.authorization = `Bearer ${env.EXPO_ACCESS_TOKEN}`;
      const res = await f(EXPO, {
        method: 'POST',
        headers,
        body: JSON.stringify(batch.map((m) => ({ to: m.token, title: m.title, body: m.body, data: m.data, sound: 'default', channelId: 'default', priority: 'high' }))),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(body?.data)) requestError = `Expo ${res.status}`;
      else tickets = body.data;
    } catch (e) {
      requestError = (e as Error).message;
    }

    for (let i = 0; i < batch.length; i++) {
      const t = tickets[i];
      if (requestError || !t) {
        failed++;
        await serviceRpc(env, f, 'finish_push', { p_id: batch[i].id, p_ok: false, p_error: requestError || 'No ticket', p_drop: false });
      } else if (t.status === 'ok') {
        sent++;
        await serviceRpc(env, f, 'finish_push', { p_id: batch[i].id, p_ok: true, p_error: null, p_drop: false });
      } else {
        const gone = t.details?.error === 'DeviceNotRegistered';
        if (gone) dropped++;
        else failed++;
        await serviceRpc(env, f, 'finish_push', { p_id: batch[i].id, p_ok: false, p_error: t.details?.error || t.message || 'error', p_drop: gone });
      }
    }
    if (batch.length < 100) break;
  }
  return json(200, { queued, sent, failed, dropped });
}

serve(handle);
