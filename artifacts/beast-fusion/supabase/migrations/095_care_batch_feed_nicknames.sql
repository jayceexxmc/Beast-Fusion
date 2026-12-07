begin;

alter table public.bf_companions add column nickname text
 check(nickname is null or (length(nickname) between 1 and 24 and nickname !~ '[[:cntrl:]]'));

create function public.bf_care_pet_nickname(p_card uuid,p_nickname text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();value text:=nullif(trim(p_nickname),'');
begin
 if uid is null then raise exception 'Sign in required';end if;
 if value is not null and (length(value)>24 or value~'[[:cntrl:]]') then raise exception 'Nicknames must use 1–24 characters without line breaks';end if;
 perform 1 from public.profiles where id=uid for update;
 perform 1 from public.bf_companions cp join public.cards c on c.id=cp.card_id
  where cp.card_id=p_card and cp.user_id=uid and c.owner_id=uid and c.copies>0 for update of cp;
 if not found then raise exception 'Choose one of your Care Den pets';end if;
 update public.bf_companions set nickname=value where card_id=p_card and user_id=uid;
 return jsonb_build_object('card_id',p_card,'nickname',value);
end $$;

create function public.bf_care_pet_nicknames() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 return coalesce((select jsonb_object_agg(cp.card_id::text,cp.nickname)
  from public.bf_companions cp join public.cards c on c.id=cp.card_id
  where cp.user_id=auth.uid() and c.owner_id=auth.uid() and c.copies>0 and cp.nickname is not null),'{}'::jsonb);
end $$;

revoke all on function public.bf_care_pet_nickname(uuid,text),public.bf_care_pet_nicknames() from public,anon,authenticated;
grant execute on function public.bf_care_pet_nickname(uuid,text),public.bf_care_pet_nicknames() to authenticated;

-- Patch the current core action without replacing its exploration/reward wrappers.
do $patch$
declare body text;old text;replacement text;
begin
 body:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);
 old:=$old$elsif p_action='feed' then
   if w.food<1 then raise exception 'Find more food by exploring'; end if;
   if p.xp>=200+(p.level-1)*50 then raise exception 'Claim this level-up before feeding'; end if;
   update public.bf_care_wallets set food=food-1 where user_id=uid;
   delta:=20;event:=jsonb_build_object('kind','feed','message','Your companion enjoyed a meal.','food',-1);$old$;
 replacement:=$new$elsif p_action='feed' then
   if w.food<1 then raise exception 'Find more food by exploring';end if;
   if p.xp>=200+(p.level-1)*50 then raise exception 'Claim this level-up before feeding';end if;
   if coalesce(p_payload->>'quantity','1')='max' then
    -- Use the fewest available meals that reach the manual level-claim cap.
    -- One final meal may be partially credited, just as single feeding was.
    n:=least(w.food,case
     when 200+(p.level-1)*50-p.xp<=80 then ceil((200+(p.level-1)*50-p.xp)::numeric/20)::integer
     when 200+(p.level-1)*50-p.xp<=198 then greatest(5,ceil((200+(p.level-1)*50-p.xp)::numeric/22)::integer)
     when 200+(p.level-1)*50-p.xp<=456 then greatest(10,ceil((200+(p.level-1)*50-p.xp)::numeric/24)::integer)
     else greatest(20,ceil((200+(p.level-1)*50-p.xp)::numeric/26)::integer) end);
   else
    if coalesce(p_payload->>'quantity','1') not in('1','5','10','20') then raise exception 'Choose 1, 5, 10, 20 meals or Max';end if;
    n:=coalesce(p_payload->>'quantity','1')::integer;
   end if;
   if w.food<n then raise exception 'You do not have enough food for that bundle';end if;
   delta:=n*case when n>=20 then 26 when n>=10 then 24 when n>=5 then 22 else 20 end;
   if n>1 and (n-1)*(case when n-1>=20 then 26 when n-1>=10 then 24 when n-1>=5 then 22 else 20 end)>=200+(p.level-1)*50-p.xp then
    raise exception 'This bundle would waste food at the next level. Use a smaller bundle or Max';
   end if;
   update public.bf_care_wallets set food=food-n where user_id=uid;
   event:=jsonb_build_object('kind','feed',
    'message',case when n>=5 then format('Your companion enjoyed %s meals with a %s%% pet XP bonus.',n,
     case when n>=20 then 30 when n>=10 then 20 else 10 end) else format('Your companion enjoyed %s meal%s.',n,case when n=1 then '' else 's' end) end,
    'food',-n,'quantity',n,'pet_xp',least(delta,200+(p.level-1)*50-p.xp),'bonus_percent',case when n>=20 then 30 when n>=10 then 20 when n>=5 then 10 else 0 end);$new$;
 if position(old in body)=0 then raise exception 'Unexpected current Care Den feed implementation';end if;
 execute replace(body,old,replacement);
end $patch$;

notify pgrst,'reload schema';
commit;
