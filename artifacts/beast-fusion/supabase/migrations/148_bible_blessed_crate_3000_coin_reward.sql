begin;

-- Preserve the live Blessed Crate behavior and raise only its coin outcome.
create or replace function public.bf_bible_open_crate(p_user uuid, p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  s public.bf_bible_progress;
  r jsonb;
  pick integer;
  c public.cards;
begin
  if p_user is null or p_request is null then raise exception 'Sign in to open your crate'; end if;
  perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
  select * into s from public.bf_bible_progress where user_id=p_user for update;
  select receipt into r from public.bf_blessed_openings where user_id=p_user and request_id=p_request;
  if r is not null then return r; end if;
  if s.user_id is null or s.sealed_crates<1 then raise exception 'Earn a Blessed Crate by claiming six reading rewards'; end if;

  pick:=coalesce(s.pending_outcome,public.bf_random_int(3));
  if pick=0 then
    c:=public.bf_blessed_fusion(p_user,p_request);
    if c.id is null then
      update public.bf_bible_progress set pending_outcome=0 where user_id=p_user;
      return jsonb_build_object(
        'request_id',p_request,'outcome','unavailable','sealed_crates',s.sealed_crates,
        'message','No undiscovered three-Mythic recipe is available right now. Your crate and selected fusion reward are reserved; retry after more eligible Mythic animals or recipes are added.'
      );
    end if;
    r:=jsonb_build_object('outcome','triple_fusion','card',to_jsonb(c));
  elsif pick=1 then
    perform public.bf_credit_coins(p_user,'blessed-crate:'||p_request,'bible',3000,'{"reward":"blessed_crate"}');
    r:=jsonb_build_object('outcome','coins','coins',3000);
  else
    insert into public.bf_ranked_inventory(user_id) values(p_user) on conflict do nothing;
    update public.bf_ranked_inventory set variant_tokens=variant_tokens+1 where user_id=p_user;
    r:=jsonb_build_object('outcome','variant_token');
  end if;

  update public.bf_bible_progress
    set sealed_crates=sealed_crates-1,pending_outcome=null
    where user_id=p_user returning * into s;
  r:=r||jsonb_build_object('request_id',p_request,'sealed_crates',s.sealed_crates);
  insert into public.bf_blessed_openings(user_id,request_id,receipt) values(p_user,p_request,r);
  return r;
end $function$;

revoke all on function public.bf_bible_open_crate(uuid,uuid) from public, anon, authenticated;
grant execute on function public.bf_bible_open_crate(uuid,uuid) to service_role;

commit;
