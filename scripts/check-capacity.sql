-- Run only against newly provisioned, unused capacity tables. Fixtures are rolled back.
begin;
do $$
declare i integer; ticket uuid; client text; state integer;
begin
  if exists(select 1 from public.intelligence_capacity_tickets) or exists(select 1 from public.intelligence_capacity_daily) then raise exception 'test requires unused capacity tables'; end if;
  for i in 1..500 loop
    ticket:=md5('capacity-fixture-'||i)::uuid; client:=md5('capacity-client-'||i);
    state:=public.intelligence_capacity('acquire',ticket,client);
    if state <> (case when i<=4 then 0 else 1 end) then raise exception 'admission failed %',i; end if;
  end loop;
  if public.intelligence_capacity('acquire',md5('capacity-extra')::uuid,md5('capacity-extra-client'))<>2 then raise exception 'queue cap failed'; end if;
  for i in 1..500 loop perform public.intelligence_capacity('release',md5('capacity-fixture-'||i)::uuid,md5('capacity-client-'||i)); end loop;
  for i in 1..15 loop
    ticket:=md5('budget-fixture-'||i)::uuid;client:=md5('budget-client-'||i);
    if public.intelligence_capacity('acquire',ticket,client)<>0 or public.intelligence_capacity('reserve',ticket,client,60000)<>0 then raise exception 'budget reservation failed %',i; end if;
    if i=1 and public.intelligence_capacity('reserve',ticket,client,1)<>4 then raise exception 'client budget cap failed'; end if;
    perform public.intelligence_capacity('release',ticket,client,0);
  end loop;
  ticket:=md5('budget-extra')::uuid;client:=md5('budget-extra-client');perform public.intelligence_capacity('acquire',ticket,client);
  if public.intelligence_capacity('reserve',ticket,client,1)<>3 then raise exception 'daily budget cap failed'; end if;
end;
$$;
rollback;
select 'passed: 500 tickets, 4 active, queue cap, client cap and 900000 daily budget; fixtures rolled back' as verification;
