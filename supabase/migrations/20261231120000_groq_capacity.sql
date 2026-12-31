-- Additive, opt-in capacity controls. No lecture contents or student records stored.
create table public.groq_capacity_daily (
  day date not null, client text not null, tokens bigint not null default 0 check(tokens >= 0),
  primary key(day, client)
);
create table public.groq_capacity_tickets (
  id uuid primary key, client text not null, created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default clock_timestamp() + interval '5 minutes',
  active boolean not null default false, day date not null default (now() at time zone 'UTC')::date,
  reserved bigint not null default 0 check(reserved >= 0)
);
create index groq_capacity_order on public.groq_capacity_tickets(created_at, id);
alter table public.groq_capacity_daily enable row level security;
alter table public.groq_capacity_tickets enable row level security;
revoke all on public.groq_capacity_daily, public.groq_capacity_tickets from public, anon, authenticated, service_role;

create function public.groq_capacity(p_action text, p_ticket uuid, p_client text, p_tokens integer default 0)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  ticket public.groq_capacity_tickets%rowtype;
  today date := (clock_timestamp() at time zone 'UTC')::date;
  running integer; place bigint; refund bigint;
begin
  if p_client !~ '^[a-f0-9]{16,64}$' or p_tokens < 0 or p_tokens > 180000 then raise exception 'invalid capacity request'; end if;
  -- Serializes admissions/reservations across every Vercel instance and route.
  perform pg_advisory_xact_lock(127843, 902);
  delete from public.groq_capacity_tickets where expires_at <= clock_timestamp();
  delete from public.groq_capacity_daily where day < today - 2;
  select * into ticket from public.groq_capacity_tickets where id = p_ticket;
  if found and ticket.client <> p_client then raise exception 'invalid capacity owner'; end if;
  if p_action = 'acquire' then
    if ticket.id is null then
      if (select count(*) from public.groq_capacity_tickets) >= 500 then return 2; end if;
      insert into public.groq_capacity_tickets(id,client) values(p_ticket,p_client);
      select * into ticket from public.groq_capacity_tickets where id=p_ticket;
    end if;
    if ticket.active then return 0; end if;
    select count(*) into running from public.groq_capacity_tickets where active;
    select count(*) into place from public.groq_capacity_tickets
      where not active and (created_at,id) < (ticket.created_at,ticket.id);
    if running + place >= 1 then return 1; end if;
    update public.groq_capacity_tickets set active=true where id=p_ticket;
    return 0;
  end if;
  if ticket.id is null then
    if p_action='release' then return 0; end if;
    raise exception 'capacity ticket expired';
  end if;
  if p_action in ('reserve','record') then
    if not ticket.active then raise exception 'capacity ticket inactive'; end if;
    insert into public.groq_capacity_daily(day,client) values(ticket.day,'*'),(ticket.day,p_client) on conflict do nothing;
    if p_action='reserve' and (select tokens from public.groq_capacity_daily where day=ticket.day and client='*') + p_tokens > 180000 then return 3; end if;
    if p_action='reserve' and (select tokens from public.groq_capacity_daily where day=ticket.day and client=p_client) + p_tokens > 60000 then return 4; end if;
    if p_action='reserve' and ticket.reserved=0 then
      insert into public.groq_capacity_daily(day,client) values(ticket.day,'@requests') on conflict do nothing;
      if (select tokens from public.groq_capacity_daily where day=ticket.day and client='@requests') >= 90 then return 3; end if;
      update public.groq_capacity_daily set tokens=tokens+1 where day=ticket.day and client='@requests';
    end if;
    update public.groq_capacity_daily set tokens=tokens+p_tokens where day=ticket.day and client in ('*',p_client);
    update public.groq_capacity_tickets set reserved=reserved+p_tokens where id=p_ticket;
    return 0;
  elsif p_action='release' then
    refund := least(p_tokens,ticket.reserved);
    update public.groq_capacity_daily set tokens=greatest(0,tokens-refund) where day=ticket.day and client in ('*',p_client);
    delete from public.groq_capacity_tickets where id=p_ticket;
    return 0;
  end if;
  raise exception 'invalid capacity action';
end;
$$;
revoke all on function public.groq_capacity(text, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.groq_capacity(text, uuid, text, integer) to service_role;

