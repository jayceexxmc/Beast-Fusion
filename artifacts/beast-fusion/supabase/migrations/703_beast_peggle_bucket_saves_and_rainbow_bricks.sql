begin;

alter table public.bf_peggle_levels
  add column if not exists rainbow_reward jsonb;

alter table public.bf_cosmetic_items
  add column if not exists source_peggle uuid;
alter table public.bf_cosmetic_items
  drop constraint if exists bf_cosmetic_items_source_check;
alter table public.bf_cosmetic_items
  add constraint bf_cosmetic_items_source_check
  check (num_nonnulls(
    source_exploration,
    source_adjustment,
    source_inbox,
    source_crate_opening,
    source_daily_spinner,
    source_blessed_opening_request,
    source_peggle
  ) = 1) not valid;
alter table public.bf_cosmetic_items
  validate constraint bf_cosmetic_items_source_check;

do $cosmetic_source$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.bf_cosmetic_items'::regclass
      and conname='bf_cosmetic_items_source_peggle_fkey'
  ) then
    alter table public.bf_cosmetic_items
      add constraint bf_cosmetic_items_source_peggle_fkey
      foreign key (source_peggle) references public.bf_peggle_levels(id)
      deferrable initially deferred;
  end if;
end
$cosmetic_source$;

create unique index if not exists bf_cosmetic_items_peggle_once
  on public.bf_cosmetic_items(user_id,source_peggle)
  where source_peggle is not null;

create or replace function public.bf_peggle_rainbow_reward_kind(
  p_roll integer,
  p_has_card boolean,
  p_has_cosmetic boolean
)
returns text
language plpgsql immutable set search_path=public,pg_temp as $$
declare
  choices text[]:=array['coins'];
  choice_index integer;
begin
  if p_roll not between 0 and 9999 then
    raise exception 'Rainbow reward roll must be between 0 and 9999';
  end if;
  if coalesce(p_has_card,false) then choices:=array_append(choices,'card'); end if;
  if coalesce(p_has_cosmetic,false) then choices:=array_append(choices,'cosmetic'); end if;
  choice_index:=1+floor((p_roll::numeric*cardinality(choices))/10000)::integer;
  return choices[choice_index];
end
$$;
revoke all on function public.bf_peggle_rainbow_reward_kind(integer,boolean,boolean)
  from public,anon,authenticated;

create or replace function public.bf_peggle_award_rainbow_reward(p_user uuid,p_level uuid)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  level_row public.bf_peggle_levels;
  selected_card uuid;
  card_reward jsonb;
  card_snapshot jsonb;
  selected_cosmetic record;
  has_card boolean;
  has_cosmetic boolean;
  reward_kind text;
  reward jsonb;
begin
  if p_user is null or p_level is null then
    raise exception 'Rainbow reward requires a player and Peggle level';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user::text,0));
  perform 1 from public.profiles where id=p_user for update;
  select * into level_row
  from public.bf_peggle_levels
  where id=p_level and user_id=p_user
  for update;
  if level_row.id is null then raise exception 'Beast Peggle level not found'; end if;
  if level_row.rainbow_reward is not null then return level_row.rainbow_reward; end if;

  select exists(
    select 1
    from public.bf_animal_catalog a
    left join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
    where not coalesce(d.retired,false)
      and not coalesce(d.exclusive,false)
      and not exists(
        select 1 from public.cards c
        where c.owner_id=p_user and c.source_catalog_id=a.id
      )
  ) into has_card;
  select exists(
    select 1
    from public.bf_cosmetic_catalog c
    where not coalesce(c.exclusive,false)
      and c.key not in ('outline-black','outline-white')
      and not exists(
        select 1 from public.bf_cosmetic_items i
        where i.user_id=p_user and i.key=c.key and i.kind=c.kind
      )
  ) into has_cosmetic;

  reward_kind:=public.bf_peggle_rainbow_reward_kind(
    public.bf_random_int(10000),has_card,has_cosmetic
  );
  if reward_kind='card' then
    select a.id into selected_card
    from public.bf_animal_catalog a
    left join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
    where not coalesce(d.retired,false)
      and not coalesce(d.exclusive,false)
      and not exists(
        select 1 from public.cards c
        where c.owner_id=p_user and c.source_catalog_id=a.id
      )
    order by random()
    limit 1;
    if selected_card is not null then
      card_reward:=public.bf_room_raid_animal_card_reward(
        jsonb_build_object('catalog_card_id',selected_card::text)
      );
      perform public.bf_room_raid_award_animal_card(p_user,card_reward);
      card_snapshot:=card_reward->'catalog_card';
      reward:=jsonb_build_object(
        'kind','card',
        'name',card_snapshot->>'name',
        'coins',0,
        'card',jsonb_build_object(
          'card_id',selected_card,
          'name',card_snapshot->>'name',
          'rarity',card_snapshot->>'rarity',
          'element',card_snapshot->>'element',
          'image_path',card_snapshot->'image_path',
          'art_seed',card_snapshot->'art_seed'
        ),
        'cosmetic',null
      );
    end if;
  elsif reward_kind='cosmetic' then
    select c.key,c.kind,c.name,c.symbol
    into selected_cosmetic
    from public.bf_cosmetic_catalog c
    where not coalesce(c.exclusive,false)
      and c.key not in ('outline-black','outline-white')
      and not exists(
        select 1 from public.bf_cosmetic_items i
        where i.user_id=p_user and i.key=c.key and i.kind=c.kind
      )
    order by random()
    limit 1;
    if found then
      insert into public.bf_cosmetic_items(user_id,key,kind,source_peggle)
      values(p_user,selected_cosmetic.key,selected_cosmetic.kind,p_level);
      reward:=jsonb_build_object(
        'kind','cosmetic',
        'name',selected_cosmetic.name,
        'coins',0,
        'card',null,
        'cosmetic',jsonb_build_object(
          'key',selected_cosmetic.key,
          'kind',selected_cosmetic.kind,
          'name',selected_cosmetic.name,
          'symbol',selected_cosmetic.symbol
        )
      );
    end if;
  end if;

  if reward is null then
    perform public.bf_credit_coins(
      p_user,
      'beast-peggle-rainbow:'||p_level::text,
      'minigame',
      1000,
      jsonb_build_object('game','beastpeggle','level',level_row.level_number,'source','rainbow_brick')
    );
    reward:=jsonb_build_object(
      'kind','coins','name','1,000 coins','coins',1000,'card',null,'cosmetic',null
    );
  end if;

  update public.bf_peggle_levels
  set rainbow_reward=reward
  where id=p_level and user_id=p_user
  returning rainbow_reward into reward;
  return reward;
end
$$;
revoke all on function public.bf_peggle_award_rainbow_reward(uuid,uuid)
  from public,anon,authenticated;

do $state_patch$
declare
  definition text:=pg_get_functiondef('public.bf_peggle_state(uuid)'::regprocedure);
  old_text text:=$old$'card_reward',l.card_reward,'card_claimed',l.card_claimed,'started_at',l.started_at$old$;
  new_text text:=$new$'card_reward',l.card_reward,'card_claimed',l.card_claimed,
      'rainbow_reward',l.rainbow_reward,'started_at',l.started_at$new$;
begin
  if position('rainbow_reward' in definition)>0 then return; end if;
  if position(old_text in definition)=0 then
    raise exception 'Unexpected Beast Peggle state shape; rainbow reward receipt was not added';
  end if;
  execute replace(definition,old_text,new_text);
end
$state_patch$;

do $shot_patch$
declare
  definition text:=pg_get_functiondef(
    'public.bf_peggle_apply_shot(uuid,uuid,text,integer,double precision,jsonb)'::regprocedure
  );
  old_text text;
  new_text text;
begin
  if position('bf_peggle_award_rainbow_reward(p_user,l.id)' in definition)>0 then return; end if;

  old_text:=$decl$  card_hit boolean;$decl$;
  new_text:=$decl$  card_hit boolean;
  rainbow_reward_value jsonb;
  rainbow_peg_id integer;$decl$;
  if position(old_text in definition)=0 then
    raise exception 'Unexpected Beast Peggle shot variables; rainbow reward was not added';
  end if;
  definition:=replace(definition,old_text,new_text);

  old_text:=$update$  update public.bf_peggle_levels
  set cleared_peg_ids=$update$;
  new_text:=$update$  select (hit.value->>'peg_id')::integer into rainbow_peg_id
  from jsonb_array_elements(p_result->'hits') as hit(value)
  where hit.value->>'kind'='rainbow'
    and exists(
      select 1
      from jsonb_array_elements_text(p_result->'cleared_peg_ids') as cleared(value)
      where cleared.value=hit.value->>'peg_id'
    )
  limit 1;
  if rainbow_peg_id is not null then
    rainbow_reward_value:=public.bf_peggle_award_rainbow_reward(p_user,l.id);
  end if;

  update public.bf_peggle_levels
  set cleared_peg_ids=$update$;
  if position(old_text in definition)=0 then
    raise exception 'Unexpected Beast Peggle shot update; rainbow reward claim was not added';
  end if;
  definition:=replace(definition,old_text,new_text);

  old_text:=$response$      'card_awarded',card_awarded,
      'reward',l.receipt$response$;
  new_text:=$response$      'card_awarded',card_awarded,
      'rainbow_reward',rainbow_reward_value,
      'reward',l.receipt$response$;
  if position(old_text in definition)=0 then
    raise exception 'Unexpected Beast Peggle shot response; rainbow reward receipt was not added';
  end if;
  definition:=replace(definition,old_text,new_text);
  execute definition;
end
$shot_patch$;

revoke all on function public.bf_peggle_rainbow_reward_kind(integer,boolean,boolean),
  public.bf_peggle_award_rainbow_reward(uuid,uuid) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
