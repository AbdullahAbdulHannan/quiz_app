# AI chat (paused)

AI chat is switched off for now. The code was kept, fully commented, so nothing has to be rewritten later.

| File here | Put it back at | Notes |
| --- | --- | --- |
| `ai.tsx` | `src/app/(tabs)/ai.tsx` | chat screen (written for the old REST API: switch its calls to the `ai-chat` Edge Function and the `ai_status`, `ai_history`, `ai_clear_history` database functions) |
| `plans.tsx` | `src/app/plans.tsx` | plans screen (needs a `plans` list function; plan prices come from the `plans` table) |
| `ai-types.ts` | `src/lib/types.ts` | `Plan`, `AiStatus`, `ChatMsg` |

## To enable

1. Remove the leading `// ` from the files you need and move them as above.
2. Backend: `supabase/disabled/ai_chat.sql` (new migration) and `supabase/disabled/ai-chat/index.ts` (move to `supabase/functions/ai-chat/`, deploy, set `GROQ_API_KEY`).
3. In `src/app/(tabs)/_layout.tsx` add `<Tabs.Screen name="ai" ... />`; in `src/app/_layout.tsx` add the `plans` screen.
4. In `src/app/checkout.tsx` add a plan branch (the old one loaded the plan, showed its price and called the order API with `kind: 'plan'`) and make `_mark_paid` activate subscriptions.
5. Terms and Privacy: re-add the AI Tutor paragraphs (AI Tutor plans and daily limits, and "chat messages are sent to Groq").
