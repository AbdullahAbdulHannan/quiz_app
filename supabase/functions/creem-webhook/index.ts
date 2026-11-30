// Receives Creem payment events. Deploy with --no-verify-jwt (Creem has no Supabase token); the HMAC signature is the check.
// Secrets: CREEM_WEBHOOK_SECRET (+ SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, set automatically by Supabase)
import { CORS, json, serviceRpc, serve, type Env, type Fetch } from '../_shared/db.ts';

async function hmacHex(secret: string, raw: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}

function sameString(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function handle(req: Request, env: Env, f: Fetch): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  if (!env.CREEM_WEBHOOK_SECRET) return json(503, { error: 'Webhook not configured' });

  const raw = await req.text();
  const sig = req.headers.get('creem-signature') || '';
  if (!sameString(sig, await hmacHex(env.CREEM_WEBHOOK_SECRET, raw))) return json(401, { error: 'Bad signature' });

  let event: any;
  try {
    event = JSON.parse(raw);
  } catch {
    return json(400, { error: 'Bad body' });
  }

  if (event.eventType === 'checkout.completed') {
    const obj = event.object || {};
    const orderId = Number(obj.metadata?.orderId || String(obj.request_id || '').replace('order-', ''));
    const completed = !obj.status || obj.status === 'completed';
    if (Number.isInteger(orderId) && orderId > 0 && completed) {
      try {
        // the database checks the paid product matches the one this order was created for
        await serviceRpc(env, f, 'mark_order_paid', { p_order_id: orderId, p_product_id: obj.product?.id ?? obj.order?.product ?? null });
      } catch (e) {
        console.error('mark_order_paid failed', orderId, (e as Error).message);
        return json(500, { error: 'Could not record payment' }); // non-2xx makes Creem retry
      }
    }
  }
  return json(200, { received: true });
}

serve(handle);
