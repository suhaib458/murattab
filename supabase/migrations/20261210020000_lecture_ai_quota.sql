create table public.lecture_ai_quota (
  singleton boolean primary key default true check (singleton),
  minute_start timestamptz not null,
  minute_calls integer not null,
  day_start timestamptz not null,
  day_calls integer not null
);

alter table public.lecture_ai_quota enable row level security;
revoke all on public.lecture_ai_quota from public, anon, authenticated, service_role;

create function public.reserve_lecture_ai_request()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_time_utc timestamptz;
  minute_bucket timestamptz;
  day_bucket timestamptz;
  quota public.lecture_ai_quota%rowtype;
begin
  insert into public.lecture_ai_quota values (true, '-infinity', 0, '-infinity', 0)
    on conflict (singleton) do nothing;
  select * into strict quota from public.lecture_ai_quota where singleton for update;
  current_time_utc := clock_timestamp();
  minute_bucket := date_trunc('minute', current_time_utc, 'UTC');
  day_bucket := date_trunc('day', current_time_utc, 'UTC');
  if quota.minute_start <> minute_bucket then quota.minute_calls := 0; end if;
  if quota.day_start <> day_bucket then quota.day_calls := 0; end if;

  if quota.day_calls >= 12 then
    return ceil(extract(epoch from day_bucket + interval '24 hours' - current_time_utc))::integer;
  end if;
  if quota.minute_calls >= 4 then
    return ceil(extract(epoch from minute_bucket + interval '1 minute' - current_time_utc))::integer;
  end if;

  update public.lecture_ai_quota
    set minute_start = minute_bucket, minute_calls = quota.minute_calls + 1,
        day_start = day_bucket, day_calls = quota.day_calls + 1
    where singleton;
  return 0;
end;
$$;

revoke all on function public.reserve_lecture_ai_request() from public, anon, authenticated;
grant execute on function public.reserve_lecture_ai_request() to service_role;
