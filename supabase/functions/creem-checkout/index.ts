// Starts a Creem card checkout for a booking. Called by the app with the signed-in user's token.
// Secrets: CREEM_API_KEY, CREEM_BASE_URL (optional, default live), PAYMENT_RETURN_URL
import { CORS, json, rpc, RpcError, serve, type Env, type Fetch } from '../_shared/db.ts';

export async function handle(req: Request, env: Env, f: Fetch): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /i, '');
  if (!token) return json(401, { error: 'Sign in required' });
  if (!env.CREEM_API_KEY) return json(503, { error: 'Card payments are not set up yet' });

  let sessionId: number;
  try {
    sessionId = Number((await req.json()).sessionId);
  } catch {
    return json(400, { error: 'Bad request' });
  }
  if (!Number.isInteger(sessionId) || sessionId <= 0) return json(400, { error: 'Bad request' });

  // creates the order as this user (checks ownership, slot and settings inside the database)
  let order: { orderId: number; productId: string; email?: string };
  try {
    order = await rpc(env, f, token, 'create_card_order', { p_session_id: sessionId });
  } catch (e) {
    const err = e as RpcError;
    return json(err.status === 401 ? 401 : 400, { error: err.message });
  }

  const base = env.CREEM_BASE_URL || 'https://api.creem.io';
  const body: Record<string, unknown> = {
    product_id: order.productId,
    request_id: `order-${order.orderId}`,
    metadata: { orderId: String(order.orderId) },
  };
  if (order.email) body.customer = { email: order.email };
  if (env.PAYMENT_RETURN_URL) body.success_url = env.PAYMENT_RETURN_URL;

  try {
    const res = await f(`${base}/v1/checkouts`, {
      method: 'POST',
      headers: { 'x-api-key': env.CREEM_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.checkout_url) throw new Error(`Creem ${res.status}`);
    return json(200, { orderId: order.orderId, checkoutUrl: data.checkout_url });
  } catch {
    await rpc(env, f, token, 'cancel_card_order', { p_order_id: order.orderId }).catch(() => {});
    return json(502, { error: 'Could not start card checkout, try again' });
  }
}

serve(handle);
