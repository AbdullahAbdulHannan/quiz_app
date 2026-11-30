# QuizHive

Free quiz contests with certificates, plus paid 1-to-1 tutoring sessions. Expo (React Native) app + Supabase backend.

- **Contests are free.** Live, timed, scored on correctness and speed. Leaderboards for every contest, including past ones.
- **Certificates.** Players who answer at least half of a contest's questions get a *Certificate of Participation* and a *Certificate of Position* (rank, "Top X%", score percentage). Share sheet (WhatsApp, Instagram, Facebook, TikTok, X, ...) and download to Photos.
- **Screenshots blocked during live questions** (Android and iOS), plus a per-player watermark and an on-screen notice aimed at AI assistants.
- **Tutoring.** Pick a length and time, pay by manual PKR transfer (admin approves) or card (Creem), get a video link.
- **Register first.** Nothing works without an account. Email + password, optional email-code confirmation, password reset by code.
- **AI chat: paused.** All its code is kept, commented out (see "AI chat" below).
- **Math Solver.** Type a question, choose a photo, or write on the Inkpad canvas. Get worked steps, graphs, statistical charts, and diagrams assembled from geometric shapes.

```
app/        Expo app (Expo Router, TypeScript)
supabase/   migrations, seed, Edge Functions, tests, commented AI chat backend
web/        payment-done.html (page shown after a card payment)
```

## 1. Supabase setup

1. Create a project at supabase.com.
2. **SQL editor:** run `supabase/migrations/20261115000100_schema.sql`, then `20261115000200_functions.sql`, then `20261116000100_lobby_meet_push.sql` (lobby, Google Meet join window, push notifications) (or `supabase db push` with the CLI). Optionally run `supabase/seed.sql` for two sample contests.
3. **Authentication > Providers > Email:** keep it enabled. Choose whether to *Confirm email*:
   - Off: players are signed in right after registering.
   - On: players get a 6-digit code (the app has a screen for it). Edit **Authentication > Email Templates** (Confirm signup and Reset password) so the body contains `{{ .Token }}`, for example `Your QuizHive code is {{ .Token }}`.
   - Set the minimum password length to 8.
   - Supabase's built-in email sender is limited to a few emails an hour: add your own SMTP (for example Resend) under **Authentication > SMTP** before launch.
4. **Make yourself admin** (after registering in the app):
   ```sql
   update public.profiles set role = 'admin' where id = (select id from auth.users where email = 'you@example.com');
   ```
5. **Edit the business settings** in the table editor:
   - `settings`: tutor days and hours (`utc_offset_minutes` 300 = Karachi), lead time, slot hold minutes, JazzCash/Easypaisa instructions, support email, meeting base URL, `certificate_min_answered_percent` (default 50), `card_enabled`.
   - `session_types`: prices (PKR and USD). Paste the Creem product id into `creem_product_id` to allow card payment for that length.

Security model: every table has row level security on and no policies, and the app roles have no table access. The app only calls the database functions in the second migration, and each one checks who is calling. Correct answers are never sent to the app while a question is live.

## 2. Edge Functions (card payments and emails)

Needed only for card payments and email notifications (booking confirmations, payment results, session reminders). Manual PKR payments work without them, but admins and players then get no emails.

```
supabase functions deploy creem-checkout
supabase functions deploy creem-webhook --no-verify-jwt
supabase functions deploy send-notifications --no-verify-jwt
supabase functions deploy send-push --no-verify-jwt
supabase secrets set CREEM_API_KEY=... CREEM_WEBHOOK_SECRET=... PAYMENT_RETURN_URL=https://YOUR-HOST/payment-done.html \
  RESEND_API_KEY=... EMAIL_FROM="QuizHive <hello@yourdomain.com>" CRON_SECRET=pick-a-long-random-string
# test mode: also set CREEM_BASE_URL=https://test-api.creem.io
```

- **Creem:** create one product per session length, paste each id into `session_types.creem_product_id`, set `settings.card_enabled = true`, and add a webhook in Creem pointing to `https://YOUR-PROJECT-REF.supabase.co/functions/v1/creem-webhook` for the `checkout.completed` event, with the same signing secret as `CREEM_WEBHOOK_SECRET`.
- **Payment return page:** host `web/payment-done.html` anywhere static (Supabase serves Edge Function HTML as plain text, so it cannot live there) and put its URL in `PAYMENT_RETURN_URL`.
- **Push notifications:** `send-push` runs every minute from `supabase/optional/cron.sql` (new contest, reminders, lobby open, results, session reminders, daily nudge) and sends admin broadcasts. Remote push needs a development build and an EAS project id (not Expo Go on Android); phone-side reminders work in Expo Go.
- **Google Meet:** put your room link in `settings.meeting_url`; players get it only inside the join window.
- **Emails:** enable `pg_cron` and `pg_net`, then run `supabase/optional/cron.sql` (fill in your project ref and `CRON_SECRET`). Admin alerts go to every profile with role `admin`.

## 3. The app

```
cd app
cp .env.example .env      # EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY
npm install
npx expo start
```

Screenshot blocking and saving to Photos need a development build or a release build, not Expo Go: `npx expo run:android` / `run:ios` or EAS Build. Change the bundle ids and `supportEmail` in `app.json`, and the placeholder support email in the `settings` table.

Screens: Home (your stats, live/upcoming contests, recent results, next session), Contests (Live & upcoming / Past results / My contests), contest (join, play, final leaderboard, answer review, certificates), Tutor (book, pay, join, rate), Profile (certificates, name, delete account with password re-entry), Admin (stats, contest editor with screenshot flags per player, payment approval, session links and status).

## 4. Math Solver setup

1. Apply the migrations in `supabase/migrations` in timestamp order. Use `supabase db push` for a linked project that tracks migrations through the CLI.
2. Set `GROQ_API_KEY` as a Supabase Edge Function secret. Deploy with `supabase functions deploy math-solve`. The function validates the signed-in user through Supabase before calling Groq.
3. Rebuild the mobile app to include Inkpad and the camera permission configuration. Expo Go supports typing and photos. Inkpad also supports web browsers with Pointer Events.

GPT-OSS 120B handles text. Qwen 3.8 27B reads photos and handwriting and can also solve with the original image as context. The optional secrets `GROQ_MATH_MODEL` and `GROQ_VISION_MODEL` override those defaults. Both models must support JSON mode, and the vision model must also accept images. QuizHive validates the returned solutions and figures.

Each account can make 30 requests per UTC day. Transcribing an image and solving its confirmed question count as separate requests. Math chat history saves questions and answers per account. Follow-ups send the first and most recent exchanges in that chat to Groq with the current question and attachment. Saved history contains the transcribed text, and the original images are used during the current request. Worked answers get a second Groq review that checks the math and replaces a faulty draft when possible.

On a configured build, test a typed root problem such as √(x+2) = x (only x = 2), a photo with an ambiguous exponent, and the same equation written with Inkpad. Check that the transcription is editable, that cancel and retry work, and that the app renders the solution. Try plotting y = 1/x to confirm the two branches stay separate, and a unit-circle explanation to confirm the sine and cosine values change with the angle.

## 5. Tests

```
cd supabase/test && npm install && npm test
```

- `sql.test.mjs` (218 checks): runs the real migrations on an in-process Postgres (PGlite) and tests permissions, contest timing and scoring, tied ranks, certificates, screenshot reports, tutoring slots and bookings, payments, outbox, admin and account deletion.
- `functions.test.mjs` (28 checks): runs the real Edge Function code against the same database, with Creem and Resend faked.
- `functions.test.mjs` (36 checks, Edge Functions incl. send-push) and `import.test.mjs` (question file parser).
- `fake-supabase.mjs`: a small local stand-in for Supabase Auth and the REST API on top of those migrations (`node fake-supabase.mjs`, then point the app's `.env` at `http://localhost:54321`). It is a test tool only.

## 6. AI chat (paused)

Kept, commented out, nothing deleted:

- `app/src/disabled/` (chat screen, plans screen, types) with `README.md` listing how to bring it back.
- `supabase/disabled/ai_chat.sql` (tables, plans, status/history functions) and `supabase/disabled/ai-chat/index.ts` (Groq `openai/gpt-oss-120b` Edge Function, free trial and daily limits).
- Terms and Privacy currently do not mention AI; the README in `app/src/disabled` says what to re-add.

## Limits worth knowing

- Screenshot blocking cannot stop a second phone photographing the screen. The watermark (name and player code, so a leak can be traced), the notice for AI assistants and the short question timers are deterrents, not guarantees. On web, browsers allow no blocking at all.
- Android: with the secure-window flag, screenshots usually produce nothing, and attempts that are detected are logged against the player (visible in the admin leaderboard).
- Card payments, emails and the native share and save paths have been tested only against fakes and in a browser, not against live Creem, Resend or on a physical phone.
