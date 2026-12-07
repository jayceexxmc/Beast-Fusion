begin;
alter table public.bf_crate_openings add column reward_source text check(reward_source is null or reward_source='care_level');
create function public.bf_care_level_odds() returns jsonb
language sql immutable set search_path=public,pg_temp as $$
 select jsonb_build_array(
  jsonb_build_object('kind','fusion_cell','chance',25,'amount',1),
  jsonb_build_object('kind','crate','chance',18.75,'amount',1),
  jsonb_build_object('kind','account_xp','chance',18.75,'amount',250),
  jsonb_build_object('kind','coins','chance',18.75,'amount',250),
  jsonb_build_object('kind','card','chance',18.75,'amount',1));
$$;
create function public.bf_care_level_loot(p_user uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare roll integer:=public.bf_random_int(400);key text;cfg jsonb;result jsonb;
 t public.bf_animal_catalog;c public.cards;before_level integer;after_level integer;
begin
 if p_user is distinct from auth.uid() or p_request is null then raise exception 'Invalid level reward';end if;
 if roll<100 then
  update public.bf_care_wallets set fusion_cells=fusion_cells+1 where user_id=p_user;
  return jsonb_build_object('kind','fusion_cell','cells',1,'message','Level up! You earned 1 Fusion Cell.');
 elsif roll<175 then
  select x.key into key from public.bf_crate_types x
   where (public.bf_crate_config(x.key)->>'available')::boolean order by gen_random_uuid() limit 1;
  if key is null then raise exception 'No crate types are available';end if;
  cfg:=public.bf_crate_config(key);
  -- Credit and spend the exact cost in this transaction: zero net charge.
  perform public.bf_credit_coins(p_user,'care:crate:'||p_request,'care',(cfg->>'cost')::integer,
   jsonb_build_object('free_crate',key,'request_id',p_request));
  result:=public.bf_buy_crates(md5('care:level:crate:'||p_user||':'||p_request)::uuid,1,key);
  update public.bf_crate_openings set reward_source='care_level' where id=(result->'opening'->>'id')::uuid;
  select to_jsonb(o) into cfg from public.bf_crate_openings o where id=(result->'opening'->>'id')::uuid;
  update public.bf_crate_batches set openings=jsonb_build_array(cfg)
   where user_id=p_user and request_id=md5('care:level:crate:'||p_user||':'||p_request)::uuid;
  return jsonb_build_object('kind','crate','crate_key',key,'opening',result->'opening',
   'message','Level up! You earned a free '||(public.bf_crate_config(key)->>'name')||'.')||jsonb_build_object('opening',cfg);
 elsif roll<250 then
  select level into before_level from public.profiles where id=p_user for update;
  perform set_config('bf.reward_match_id','',true);perform set_config('bf.reward_room_id','',true);
  update public.profiles set total_xp=total_xp+250,level=public.level_for_xp(total_xp+250)
   where id=p_user returning level into after_level;
  return jsonb_build_object('kind','account_xp','account_xp',250,'level_before',before_level,
   'level_after',after_level,'message','Level up! You earned 250 account XP.');
 elsif roll<325 then
  perform public.bf_credit_coins(p_user,'care:level:'||p_request,'care',250,jsonb_build_object('request_id',p_request));
  return jsonb_build_object('kind','coins','coins',250,'message','Level up! You earned 250 coins.');
 else
  select * into t from public.bf_animal_catalog order by gen_random_uuid() limit 1;
  if t.id is null then raise exception 'Animal catalog unavailable';end if;
  select * into c from public.cards where owner_id=p_user and source_catalog_id=t.id for update;
  if c.id is null then
   insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
    values(p_user,t.name,t.element,t.power,'Animal',t.rarity,t.id,t.species,t.art_seed,'Earned through a Care Den level-up.')
    returning * into c;
  else update public.cards set copies=copies+1 where id=c.id returning * into c;
  end if;
  return jsonb_build_object('kind','card','card',to_jsonb(c),'message','Level up! You found '||coalesce(c.shared_name,c.name)||'.');
 end if;
end $$;
revoke all on function public.bf_care_level_loot(uuid,uuid),public.bf_care_level_odds() from public,anon,authenticated;

do $patch$
declare body text;old text;
begin
 body:=pg_get_functiondef('public.bf_care_action(text,jsonb)'::regprocedure);
 old:=$old$update public.bf_care_wallets set fusion_cells=fusion_cells+1 where user_id=uid;
   event:=jsonb_build_object('kind','level','message','Level up! You earned one Fusion Cell.','cells',1);$old$;
 if position(old in body)=0 then raise exception 'Unexpected Care Den level reward';end if;
 body:=replace(body,old,$new$event:=public.bf_care_level_loot(uid,req);
   event:=event||jsonb_build_object('kind','level','reward',event);$new$);
 -- Serialize profile before care/economy wallets, as match settlements do.
 body:=replace(body,'perform public.bf_care_tick();',
  'perform 1 from public.profiles where id=uid for update;
   perform public.bf_care_tick();');
 execute body;
 body:=pg_get_functiondef('public.bf_care_state()'::regprocedure);
 body:=replace(body,'''server_time'',clock_timestamp()', '''level_reward_odds'',public.bf_care_level_odds(),''server_time'',clock_timestamp()');
 execute body;
 body:=pg_get_functiondef('public.bf_economy_state()'::regprocedure);
 body:=replace(body,'''bonus_copy_card_id'',o.bonus_copy_card_id',
  '''bonus_copy_card_id'',o.bonus_copy_card_id,''reward_source'',o.reward_source');
 execute body;
end $patch$;

-- War is retired without deleting history or charging cancellation penalties.
update public.bf_mini_rooms set status='closed',expires_at=clock_timestamp(),version=version+1
 where game='war' and status in('waiting','preparing','active');
do $patch$
declare body text;
begin
 body:=pg_get_functiondef('public.bf_mini_lobby(text,jsonb)'::regprocedure);
 if position('if p_action in(''create'',''join'') then' in body)=0 then raise exception 'Unexpected minigame lobby';end if;
 body:=replace(body,'if p_action in(''create'',''join'') then',
  'if p_action=''create'' and p_payload->>''game''=''war'' then raise exception ''War has been retired. Choose YouKnow or Blackjack.'';end if;
   if p_action in(''create'',''join'') then');
 execute body;
end $patch$;

create function public.bf_reward_odds() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare n integer;rarities jsonb;crates jsonb;styles integer;style_groups jsonb;offered integer;
begin
 select count(*) into n from public.bf_animal_catalog;
 select coalesce(jsonb_agg(jsonb_build_object('rarity',rarity,'count',amount,
  'percentage',amount*100.0/greatest(n,1))),'[]') into rarities
 from(select rarity,count(*) amount from public.bf_animal_catalog group by rarity) x;
 select coalesce(jsonb_agg(public.bf_crate_config(key) order by key),'[]'),
  count(*) filter(where (public.bf_crate_config(key)->>'available')::boolean)
  into crates,offered from public.bf_crate_types;
 select count(*) into styles from public.bf_cosmetic_catalog;
 select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'count',amount,
  'conditional_percentage',amount*100.0/greatest(styles,1))),'[]') into style_groups
 from(select kind,count(*) amount from public.bf_cosmetic_catalog group by kind) x;
 return jsonb_build_object('generated_at',clock_timestamp(),'level_rewards',public.bf_care_level_odds(),
  'free_crate',jsonb_build_object('available_types',offered,'conditional_percentage',100.0/greatest(offered,1),
    'note','One available type is chosen uniformly. Normal crate food, extra-copy and Fusion Cell rolls apply. No net coin charge.'),
  'crates',crates,'catalog',jsonb_build_object('size',n,'rarities',rarities,
   'per_animal_percentage',100.0/greatest(n,1)),
  'crate_food',jsonb_build_object('chance',100,'min',1,'max',10,'each_amount_percentage',10),
  'crate_fusion_cell',jsonb_build_object('chance',5,'amount',1),
  'crate_bonus_copy',jsonb_build_object('chance',5,'amount',1,'copy_cap',99),
  'exploration', (select jsonb_agg(public.bf_exploration_rewards(i) order by i) from generate_series(1,10)i),
  'exploration_duration',jsonb_build_object('min',1,'max',10,'each_duration_percentage',10),
  'cosmetics',jsonb_build_object('count',styles,'per_style_conditional_percentage',100.0/greatest(styles,1),'kinds',style_groups),
  'care_battle',jsonb_build_object('win_percentage',50,'loss_percentage',50,'win_card_xp',25,'loss_card_xp',-10),
  'fusion_random_power',jsonb_build_object('min',0,'max',10,'each_value_percentage',100.0/11),
  'notes',jsonb_build_array(
   'Level rewards are one mutually exclusive roll. Each normal crate bonus is a separate roll.',
   'Animal outcomes select uniformly from the current catalog; rarity chances follow catalog counts.',
   'Normal and elemental crate base cards are drawn without replacement within that crate. Displayed rarity chances are per-card marginal chances.',
   'Premium crates use their displayed per-card rarity weights with replacement. A bonus copy repeats one of the awarded cards, not a new rarity roll.',
   'The extra-copy bonus is skipped if every awarded card has reached the existing 99-copy cap.',
   'Food and exploration reward amounts are uniform integers in the displayed range. Card XP is capped at the next manual level-up.',
   'A cosmetic bonus is independent of the exploration main find; every catalog style is equally likely conditional on that bonus.',
   'XP account level-ups can also award the usual fixed level-up coins; these are not a random reward.',
   'YouKnow and Blackjack payouts follow their published game rules and player decisions, not fixed loot-drop or guaranteed-win percentages.',
   'Odds do not increase after losses or unsuccessful rolls. No pity mechanism is applied.'));
end $$;
revoke all on function public.bf_reward_odds() from public;
grant execute on function public.bf_reward_odds() to anon,authenticated;
notify pgrst,'reload schema';
commit;
