begin;
create function public.bf_youknow_mythic_pool(p_user uuid)
returns setof public.bf_crate_animal_pool language sql stable security definer set search_path=public,pg_temp as $$
 select a.* from public.bf_crate_animal_pool a
 left join public.cards c on c.owner_id=p_user and c.source_catalog_id=a.id
 where a.rarity='mythical' and coalesce(c.copies,0)<99
$$;
revoke all on function public.bf_youknow_mythic_pool(uuid) from public,anon,authenticated;
do $$
declare body text;old text;
begin
 body:=pg_get_functiondef('public.bf_youknow_weekly_grant(uuid,uuid)'::regprocedure);
 body:=replace(body,'public.bf_level_card_pool(p_user,''mythical'')','public.bf_youknow_mythic_pool(p_user)');
 old:='and rarity=''mythical'' and copies<99';
 if strpos(body,old)=0 then raise exception 'Unexpected weekly species-copy selection';end if;
 body:=replace(body,old,'and copies<99');
 old:='update public.cards set copies=copies+1 where id=c.id';
 if strpos(body,old)=0 then raise exception 'Unexpected weekly copy credit';end if;
 body:=replace(body,old,'update public.cards set copies=copies+1,rarity=''mythical'' where id=c.id');
 execute body;
 body:=pg_get_functiondef('public.bf_youknow_weekly_state(date)'::regprocedure);
 old:='public.bf_level_card_pool(uid,''mythical'')';
 if strpos(body,old)=0 then raise exception 'Unexpected weekly odds pool';end if;
 execute replace(body,old,'public.bf_youknow_mythic_pool(uid)');
end $$;
notify pgrst,'reload schema';
commit;
