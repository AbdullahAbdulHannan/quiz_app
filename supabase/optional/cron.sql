-- Optional: schedule the two background jobs.
-- 1) Dashboard > Database > Extensions: enable pg_cron and pg_net.
-- 2) Deploy the functions send-push and send-notifications, then replace YOUR-PROJECT-REF and YOUR-CRON-SECRET and run this once.

-- push notifications: contest reminders, results, session reminders, daily nudge, admin broadcasts. Every minute.
select cron.schedule(
  'quizhive-send-push',
  '* * * * *',
  $$ select net.http_post(
       url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/send-push',
       headers := jsonb_build_object('x-cron-secret', 'YOUR-CRON-SECRET', 'content-type', 'application/json'),
       body := '{}'::jsonb
     ) $$
);

-- emails (booking confirmations, payment results, session reminders). Every 5 minutes.
select cron.schedule(
  'quizhive-send-notifications',
  '*/5 * * * *',
  $$ select net.http_post(
       url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/send-notifications',
       headers := jsonb_build_object('x-cron-secret', 'YOUR-CRON-SECRET', 'content-type', 'application/json'),
       body := '{}'::jsonb
     ) $$
);

-- To stop them: select cron.unschedule('quizhive-send-push'); select cron.unschedule('quizhive-send-notifications');
