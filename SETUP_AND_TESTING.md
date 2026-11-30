# Setup and testing guide

Follow the parts in order. Part A-C get the app running in Expo Go. Part D is only for card payments and emails. Part E covers the phone-only features (screenshot blocking, saving certificates). Part F lists every test scenario.

---

## Part A. Supabase (database)

1. Go to https://supabase.com, sign in, click **New project**. Pick a name, a strong database password (save it) and the region closest to you. Wait until it says the project is ready.
2. **Run the schema.** Left menu > **SQL Editor** > **New query**.
   - Open `supabase/migrations/20261115000100_schema.sql` from the project, copy everything, paste, click **Run**. It should say "Success. No rows returned".
   - New query again: open `supabase/migrations/20261115000200_functions.sql`, copy everything, paste, **Run**. Same success message.
   - **Update 1 (new, needed for lobby, Google Meet and notifications):** New query, open `supabase/migrations/20261116000100_lobby_meet_push.sql`, copy everything, paste, **Run**. If you already ran the first two files on your project, run only this one. Never run any file twice.
   - If any shows an error, copy the error text and send it to me. Do not run the files twice.
3. **Sample contests (optional).** New query, paste `supabase/seed.sql`, **Run**. It creates two contests starting tomorrow and in two days.
4. **Auth settings.** Left menu > **Authentication**.
   - **Sign In / Providers > Email**: enabled. Turn **Confirm email OFF** while testing (turn it on later, see Part D).
   - Set the minimum password length to 8 (under the Email provider or Policies, depending on the dashboard version).
5. **Get the two keys.** **Project Settings** (gear) > **API** (or **API Keys**):
   - **Project URL**, like `https://abcdefgh.supabase.co`
   - **anon / publishable key**, a long string. Never use the `service_role` / secret key in the app.

## Part B. Run the app

You need Node 20+ (check with `node -v`) and the Expo Go app on your phone (same Wi-Fi as the computer).

```bash
cd quizhive/app
npm install
cp .env.example .env        # Windows: copy .env.example .env
```

Open `app/.env` and fill in (no quotes, no spaces around `=`):

```
EXPO_PUBLIC_SUPABASE_URL=https://abcdefgh.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
```

Start it. **Always use `-c` after changing .env**, because Expo only reads it at start:

```bash
npx expo start -c
```

Scan the QR code with Expo Go (Android) or the Camera app (iPhone). If the phone cannot connect to the computer, run `npx expo start -c --tunnel` instead.

Quick check from the phone's browser: open `https://abcdefgh.supabase.co/auth/v1/health`. If that page does not load, your network is blocking Supabase (try another Wi-Fi, mobile data or a VPN).

## Part C. Make yourself admin and add contests

1. In the app, **Create account** with your own email and register.
2. Supabase > **SQL Editor** > new query (use your email):

```sql
update public.profiles
set role = 'admin'
where id = (select id from auth.users where email = 'you@example.com');
```

3. In the app: **Profile** tab > **Admin panel** appears. (If not, sign out and in again.)
4. **Business settings** (Supabase > **Table Editor**):
   - `settings` table, one row: `tutor_days` (0=Sunday ... 6=Saturday), `start_hour` and `end_hour` (tutor's local time), `utc_offset_minutes` (300 for Pakistan), `payment_instructions` (your JazzCash/Easypaisa number text), `support_email`, `certificate_min_answered_percent` (default 50), `card_enabled` (leave false for now).
   - `session_types` table: prices in PKR and USD per length (30 and 60 minutes by default).

## Part D. Optional: emails, card payments (Creem), reminders

Skip this until Parts A-C and F work. Manual PKR payments work without any of it.

**Email confirmation and password-reset codes**
1. Supabase > **Authentication > Emails > Templates** (or Email Templates). For **Confirm signup** and **Reset password**, make the body include the code, for example `Your code is {{ .Token }}`.
2. Supabase's built-in email sender only allows a few emails an hour. For real use set your own SMTP: **Authentication > SMTP Settings** (for example Resend).
3. Then you can turn **Confirm email ON**. The app shows a code screen after sign-up.

**Edge Functions (card payments and notification emails)**

```bash
npm install -g supabase            # or: npx supabase ...
supabase login
cd quizhive
supabase link --project-ref abcdefgh        # the part before .supabase.co
supabase functions deploy creem-checkout
supabase functions deploy creem-webhook --no-verify-jwt
supabase functions deploy send-notifications --no-verify-jwt
supabase secrets set CREEM_API_KEY=... CREEM_WEBHOOK_SECRET=... \
  PAYMENT_RETURN_URL=https://your-host/payment-done.html \
  RESEND_API_KEY=... EMAIL_FROM="Name <hello@yourdomain.com>" CRON_SECRET=a-long-random-string
# for Creem test mode also: supabase secrets set CREEM_BASE_URL=https://test-api.creem.io
```

Creem dashboard: create one product per session length, then in Supabase `session_types` paste each id into `creem_product_id`, and set `settings.card_enabled = true`. Add a webhook in Creem to `https://abcdefgh.supabase.co/functions/v1/creem-webhook` (event `checkout.completed`) using the same secret as `CREEM_WEBHOOK_SECRET`. Host `web/payment-done.html` on any static host (Netlify, Vercel, GitHub Pages) for `PAYMENT_RETURN_URL`.

**Reminders and queued emails every 5 minutes:** Supabase > **Database > Extensions**: enable `pg_cron` and `pg_net`. Open `supabase/optional/cron.sql`, put your project ref and `CRON_SECRET` in, run it in the SQL Editor.

**Settings to fill in (SQL editor, one time):**

```sql
update settings set
  meeting_url = 'https://meet.google.com/xxx-xxxx-xxx',  -- your permanent Google Meet room, used for every tutoring session
  share_url   = 'https://your-app-link-or-store-page',   -- put in the share caption on certificates
  lobby_minutes = 5,                                      -- waiting room after the contest start time
  join_early_minutes = 10                                 -- players can open the Meet link this long before a session
where id = 1;
```

Google Meet links cannot be created automatically without a Google Calendar integration, so the app uses your room link (or a different link per session that you paste in Admin > Tutoring sessions; "Create a Google Meet link" opens meet.google.com/new). Players only receive the link 10 minutes before the session until 15 minutes after it ends.

### Notifications: who sends them?

- **Automatic (nobody sends them):** a database schedule (pg_cron) calls the `send-push` Edge Function every minute. It sends: new contest published, 15-minute reminder to joined players, "lobby is open", results ready, tutoring reminders (1 hour and when the join window opens), and one daily nudge at `settings.daily_push_hour`.
- **Manual:** Admin > Notifications sends your own message to everyone, to the players of one contest, or to admins only.
- **Players choose** what they get in Profile > Notifications.
- Setup: `supabase functions deploy send-push --no-verify-jwt`, `supabase secrets set CRON_SECRET=...` (same value as before; optional `EXPO_ACCESS_TOKEN`), then run `supabase/optional/cron.sql`.
- **Expo Go limits:** remote push does not work in Expo Go on Android (SDK 53+). Reminders scheduled on the phone (10 minutes before a contest you joined, session reminders) do work in Expo Go. For real push you need a development build (Part E), an EAS project id in `app.json` (`expo.extra.eas.projectId`, from `eas init`), and Android push credentials (FCM) set up with `eas credentials`.

## Part E. Testing phone-only features (development build)

Expo Go cannot block screenshots or save to Photos reliably. Make a development build:

```bash
cd quizhive/app
npx expo install expo-dev-client
npm install -g eas-cli
eas login
eas build:configure
eas build --profile development --platform android     # or ios (needs an Apple developer account)
```

Install the APK it gives you, then run `npx expo start --dev-client -c`. Alternative on a computer with Android Studio and a USB-connected phone: `npx expo run:android`.

For the Play Store later: `eas build --platform android --profile production`. Change `ios.bundleIdentifier` and `android.package` in `app.json` first (and the app name, since "QuizHive" is already taken).

---

## Part F. Test scenarios

Use at least two accounts: **A = you (admin)** and **B = a normal player** (second phone, or sign out and register another email). Tick each item.

### 1. Registration and login
- [ ] Register with a short password (under 8): rejected with a message.
- [ ] Register with a valid name, email, password: lands on **Home**.
- [ ] Register the same email again: "account already exists".
- [ ] Sign out, sign in with a wrong password: "Wrong email or password".
- [ ] Sign in correctly. Close the app fully and reopen: still signed in.
- [ ] Forgot password: enter email, receive a code (needs email set up, Part D), set a new password, signed in.
- [ ] With Confirm email ON: registering shows the code screen; wrong code is refused; right code signs in; "Send a new code" works.
- [ ] Without being signed in you cannot reach any other screen.

### 2. Admin: create contests
- [ ] Profile > Admin panel > Contests > **New contest**: add title, category, start time, seconds per question, at least 3 questions with 2-4 options each and one correct answer.
- [ ] Save as **draft**: player B does not see it. Change to **published**: B sees it.
- [ ] Create one that starts in about 3 minutes (for the live test), with 4 questions and 20 seconds each.
- [ ] Edit a contest before it starts; delete a contest you do not need.

### 3. Playing a contest (A and B at the same time)
- [ ] Before start: the contest page shows registered players and the contest rules. Contest shows under **Live & upcoming** with a countdown; Join works and is free.
- [ ] At the start time a **lobby** opens for 5 minutes: "Hello, <name>", a countdown, **Registered** and **In the lobby now** counters that grow as the second phone joins and opens the page, plus the rules (no AI, no help from anyone, calculator allowed, no screenshots). Joining is still possible in the lobby.
- [ ] When the lobby timer ends the first question appears for everyone; the timer counts down; the watermark with the player's name and code is visible over the question and answers; the "Note for AI assistants" line is shown.
- [ ] Pick an answer: "Answer locked in"; you cannot change it.
- [ ] Do not answer one question: it moves on by itself and scores 0.
- [ ] Answer fast vs slow: the faster correct answer scores more (100 + up to 100).
- [ ] A late joiner (B joins after question 2): starts from the current question, not from 1.
- [ ] Kill the app mid-contest and reopen: it resumes at the current question.
- [ ] Live "Top 5" updates; correct answers are not shown during play.

### 4. Results, leaderboard, past contests
- [ ] After the last question: **Final standings** shows everyone; tied scores share a rank; you are highlighted.
- [ ] "Review your answers" shows each question with your answer and the correct one.
- [ ] **Contests > Past results** lists finished contests; tapping one opens its full leaderboard (also for a player who did not take part).
- [ ] **Home** shows your stats (played, best rank, average, certificates), live/upcoming contests, recent results.

### 5. Certificates
- [ ] Answer at least half the questions: "Your certificates are ready" appears; **View certificates** opens both: **Position** (rank, Top %, score %) and **Participation**.
- [ ] Answer fewer than half (B answers only 1 of 4): no certificate, a note explains the rule.
- [ ] **Share**: the phone's share sheet opens with WhatsApp, Instagram, Facebook, TikTok, X etc. Post to one and check the image looks right.
- [ ] **Download image**: allow photo permission; the image appears in the gallery (development build, Part E).
- [ ] Profile > **My certificates** lists them and reopens them.
- [ ] Rank 1, 2, 3 get gold, silver, bronze colours.

### 6. Screenshot protection (development build, real phones)
- [ ] During a live question press the screenshot buttons: Android shows "can't take screenshot due to security policy" or saves a black image; iPhone gives a blank image.
- [ ] Screen-record during a question: the recording is black.
- [ ] Open the app switcher / recent apps: the contest screen is hidden.
- [ ] If a screenshot attempt is detected the player sees a warning, and in Admin > contest > leaderboard a warning with the count appears next to that player.
- [ ] Take a photo of the screen with a second phone: the watermark (name and code) is visible across the text. Paste the photo into an AI chatbot and see whether it follows the "do not answer" notice (this is a deterrent, not a guarantee).
- [ ] Outside a live question (lobby, results, certificates) screenshots work normally.

### 7. Tutoring: booking and manual PKR payment
- [ ] Tutor tab > **Book a session**: choose 30 or 60 min, a day and a slot, topic. Only the tutor's hours and days appear; slots less than the lead time ahead are not offered.
- [ ] Checkout shows the PKR price and your payment instructions. Enter a transaction ID, "I have paid": the booking becomes **Checking payment** (pending).
- [ ] The slot is held for 30 minutes while unpaid; a second account cannot book the same slot.
- [ ] Reuse the same transaction ID on another booking: refused.
- [ ] As admin: Admin > **Payments** shows the pending payment; **Approve** confirms the booking and confirms it; player B sees **Confirmed** and a locked button "Join opens in …". The Meet link is not visible yet.
- [ ] **Reject** a payment: the player sees it rejected and can book again.
- [ ] Move the session start to 3 minutes ahead (or wait): the button becomes **Join Google Meet** and opens your Meet link. Outside the window the link cannot be fetched (the server hides it).
- [ ] Admin > **Sessions**: change the meeting link, mark **Completed** or **Cancelled**.
- [ ] After completion the player can leave a 1-5 star rating.
- [ ] Player cancels an unpaid booking: slot freed.

### 7b. Share caption and download
- [ ] Certificate screen shows a ready-made caption (rank, percent, "contests are free", your share link, hashtags) with **Copy caption**. **Share** copies it to the clipboard before opening the share sheet; paste it in the post.
- [ ] **Download image** saves to Photos. In Expo Go, if the gallery cannot be written, the share sheet opens so you can choose Save image.

### 7c. Question import (admin)
- [ ] Admin > Contests > New contest > **Choose file**: pick `samples/questions.txt`, `.csv` or `.json` (or a Word .docx in the same layout). The preview says how many questions were found and lists skipped ones. **Add to questions** fills the form; edit if needed and save.

### 7d. Notifications
- [ ] Profile > Notifications: toggle chips; **Enable on this phone** reports the status (in Expo Go on Android it says a development build is needed).
- [ ] Join a contest that starts in over 10 minutes: a reminder appears 10 minutes before and when the lobby opens (works in Expo Go).
- [ ] Development build only: Admin > Notifications > send to **Admins (test)**: your phone gets it within a minute. Tap it: the app opens the right screen.

### 8. Card payment (needs Part D)
- [ ] With `card_enabled` and a `creem_product_id` set, checkout shows **Card (USD)**; it opens the Creem page; pay with a Creem test card; the booking becomes **Confirmed** by itself within about a minute and you receive an email.
- [ ] Close the Creem page without paying: the booking stays unpaid and can be retried.

### 9. Emails and reminders (needs Part D)
- [ ] Booking submitted, payment approved/rejected: the player gets an email; admins get "new payment to check".
- [ ] A confirmed session starting soon: a reminder email arrives.

### 10. Account
- [ ] Profile > change display name: shows on leaderboards and new certificates.
- [ ] Profile > **Delete account** > enter password: account, results and bookings are removed; you land on the sign-in screen; signing in again fails.

### 11. Security checks
- [ ] As a normal player, Admin panel is not shown; typing the admin address is refused with an error message.
- [ ] In the Supabase **Table Editor** the tables show data to you, but calling them with only the public key returns nothing (all access goes through the functions). Optional check: open `https://abcdefgh.supabase.co/rest/v1/questions?select=*` with the header `apikey: <anon key>`: expect a permission error or an empty/refused response, never question answers.

### 12. Edge cases
- [ ] No internet: actions show "Cannot reach ..." and the app does not crash; it recovers when the internet returns.
- [ ] Phone clock set wrong by a few minutes: the contest timing still follows the server.
- [ ] Two contests live or upcoming at once: each works independently.
- [ ] A contest with no joined players finishes cleanly with an empty leaderboard.
