-- Track usage without storing the content of questions or images.
create table public.math_usage (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  usage_day date not null,
  requests int not null
);

alter table public.math_usage enable row level security;
revoke all on public.math_usage from public, anon, authenticated, service_role;

create function public.claim_math_request(p_user uuid) returns boolean
language sql security definer set search_path = '' as $$
  with claimed as (
    insert into public.math_usage as usage (user_id, usage_day, requests)
    values (p_user, (now() at time zone 'UTC')::date, 1)
    on conflict (user_id) do update
      set usage_day = excluded.usage_day,
          requests = case when usage.usage_day = excluded.usage_day then usage.requests + 1 else 1 end
      where usage.usage_day < excluded.usage_day
         or (usage.usage_day = excluded.usage_day and usage.requests < 30)
    returning 1
  )
  select exists (select 1 from claimed);
$$;

revoke all on function public.claim_math_request(uuid) from public, anon, authenticated;
grant execute on function public.claim_math_request(uuid) to service_role;
