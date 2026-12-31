-- Synthetic fixtures only. Roll back every counter and ticket.
begin;
do $$
declare t uuid; c text; i integer;
begin
 if exists(select 1 from public.groq_capacity_daily) or exists(select 1 from public.groq_capacity_tickets) then raise exception 'requires unused new pool'; end if;
 for i in 1..90 loop
  t:=md5('groq-request-test-'||i)::uuid; c:=md5('groq-client-test-'||i);
  if public.groq_capacity('acquire',t,c)<>0 or public.groq_capacity('reserve',t,c,1)<>0 then raise exception 'admission failed %',i; end if;
  perform public.groq_capacity('release',t,c,0);
 end loop;
 t:=md5('groq-91')::uuid;c:=md5('groq-91-client');perform public.groq_capacity('acquire',t,c);
 if public.groq_capacity('reserve',t,c,1)<>3 then raise exception 'daily request guard failed'; end if;
end $$;
rollback;
begin;
do $$
declare t uuid; c text; i integer;
begin
 for i in 1..3 loop
  t:=md5('groq-token-test-'||i)::uuid;c:=md5('groq-token-client-'||i);
  if public.groq_capacity('acquire',t,c)<>0 or public.groq_capacity('reserve',t,c,60000)<>0 then raise exception 'token admission failed'; end if;
  if i=1 and public.groq_capacity('reserve',t,c,1)<>4 then raise exception 'client guard failed'; end if;
  perform public.groq_capacity('release',t,c,0);
 end loop;
 t:=md5('groq-token-extra')::uuid;c:=md5('groq-token-extra-client');perform public.groq_capacity('acquire',t,c);
 if public.groq_capacity('reserve',t,c,1)<>3 then raise exception '180K guard failed'; end if;
end $$;
rollback;
select not has_function_privilege('anon','public.groq_capacity(text,uuid,text,integer)','execute') as anon_denied, not has_function_privilege('authenticated','public.groq_capacity(text,uuid,text,integer)','execute') as browser_denied;
