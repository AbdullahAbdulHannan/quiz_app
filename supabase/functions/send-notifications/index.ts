// Sends queued emails (booking confirmations, payment results, session reminders) through Resend.
// Run it every few minutes (see supabase/optional/cron.sql). Deploy with --no-verify-jwt; it needs the x-cron-secret header.
// Secrets: CRON_SECRET, RESEND_API_KEY, EMAIL_FROM (e.g. "QuizHive <hello@yourdomain.com>")
import { json, serviceRpc, serve, type Env, type Fetch } from '../_shared/db.ts';

export async function handle(req: Request, env: Env, f: Fetch): Promise<Response> {
  if (!env.CRON_SECRET || req.headers.get('x-cron-secret') !== env.CRON_SECRET) return json(401, { error: 'Not allowed' });
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return json(503, { error: 'Email is not configured' });

  const reminders = await serviceRpc(env, f, 'queue_session_reminders');
  const batch: { id: number; to: string; subject: string; body: string }[] = await serviceRpc(env, f, 'claim_outbox', { p_limit: 20 });

  let sent = 0;
  for (const m of batch) {
    let ok = false;
    let error = '';
    try {
      const res = await f('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: env.EMAIL_FROM, to: [m.to], subject: m.subject, text: m.body }),
      });
      ok = res.ok;
      if (!ok) error = `Resend ${res.status}: ${(await res.text()).slice(0, 200)}`;
    } catch (e) {
      error = (e as Error).message;
    }
    await serviceRpc(env, f, 'finish_outbox', { p_id: m.id, p_ok: ok, p_error: ok ? null : error });
    if (ok) sent++;
  }
  return json(200, { reminders, claimed: batch.length, sent });
}

serve(handle);
