// AI CHAT (PAUSED). Everything below is commented out. To enable: remove the leading "// ", run disabled/ai_chat.sql,
// move this folder to supabase/functions/ai-chat/ and deploy it with the secret GROQ_API_KEY.
//
// import { CORS, json, rpc, serviceRpc, serve, type Env, type Fetch } from '../_shared/db.ts';
//
// const SYSTEM = `You are QuizHive's study tutor. Help students understand concepts, work through problems step by step, and prepare for exams and quizzes.
// Explain simply first, then go deeper if asked. Ask a short check question when it helps learning. If the student is stuck on a hard doubt, you may suggest booking a live 1-to-1 session with the human tutor in the app.
// Keep answers focused and under 350 words unless the student asks for more. Use plain text with short paragraphs; avoid heavy markdown and avoid tables.`;
//
// // Groq: OpenAI-compatible API. llama-3.3-70b-versatile was retired on 2026-08-16; gpt-oss-120b is the replacement.
// async function askGroq(env: Env, f: Fetch, messages: { role: string; content: string }[]) {
//   const model = env.GROQ_MODEL || 'openai/gpt-oss-120b';
//   const isReasoning = model.startsWith('openai/gpt-oss');
//   const body: Record<string, unknown> = {
//     model,
//     messages: [{ role: 'system', content: SYSTEM }, ...messages],
//     temperature: 0.5,
//     max_completion_tokens: isReasoning ? 2000 : 900,   // reasoning models spend part of this thinking
//   };
//   if (isReasoning) body.reasoning_effort = env.GROQ_REASONING_EFFORT || 'low';
//   const call = (payload: unknown) => f(`${env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1'}/chat/completions`, {
//     method: 'POST',
//     headers: { authorization: `Bearer ${env.GROQ_API_KEY}`, 'content-type': 'application/json' },
//     body: JSON.stringify(payload),
//     signal: AbortSignal.timeout(45_000),
//   });
//   let res = await call(body);
//   if (res.status === 400 && body.reasoning_effort) { delete body.reasoning_effort; res = await call(body); }  // some models reject it
//   if (res.status === 429) throw Object.assign(new Error('The AI tutor is busy right now. Wait a few seconds and try again.'), { status: 503 });
//   if (!res.ok) throw Object.assign(new Error('The AI tutor is unavailable right now. Try again in a moment.'), { status: 502 });
//   const data = await res.json().catch(() => null);
//   const reply = String(data?.choices?.[0]?.message?.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
//   if (!reply) throw Object.assign(new Error('The AI tutor returned nothing. Try again.'), { status: 502 });
//   return reply;
// }
//
// const inFlight = new Set<string>();   // best effort: one request at a time per user per function instance
//
// export async function handle(req: Request, env: Env, f: Fetch): Promise<Response> {
//   if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
//   const token = (req.headers.get('authorization') || '').replace(/^Bearer /i, '');
//   if (!token) return json(401, { error: 'Sign in required' });
//   if (!env.GROQ_API_KEY) return json(503, { error: 'AI chat is not configured yet' });
//   const text = String((await req.json().catch(() => ({}))).message || '').trim();
//   if (!text) return json(400, { error: 'Type a message' });
//   if (text.length > 4000) return json(400, { error: 'Message is too long' });
//
//   // who is calling: the status call runs as the user, so auth.uid() inside the database is the caller
//   const status = await rpc(env, f, token, 'ai_status').catch(() => null);
//   if (!status) return json(401, { error: 'Sign in required' });
//   if (!status.canSend) return json(402, {
//     error: status.subscribed ? 'You have used today’s messages. Come back tomorrow.' : 'Your free messages are used up. Get a plan to keep chatting.',
//     code: status.subscribed ? 'daily_limit' : 'subscription_required',
//   });
//   const userId = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub;
//   if (inFlight.has(userId)) return json(429, { error: 'Wait for the last answer first' });
//   inFlight.add(userId);
//   try {
//     const prep = await serviceRpc(env, f, 'ai_prepare', { p_user: userId });
//     const reply = await askGroq(env, f, [...prep.history, { role: 'user', content: text }]);
//     await serviceRpc(env, f, 'ai_store', { p_user: userId, p_user_text: text, p_reply: reply });
//     return json(200, { reply, status: await rpc(env, f, token, 'ai_status') });
//   } catch (e) {
//     return json((e as any).status || 502, { error: (e as Error).message });
//   } finally {
//     inFlight.delete(userId);
//   }
// }
//
// serve(handle);
