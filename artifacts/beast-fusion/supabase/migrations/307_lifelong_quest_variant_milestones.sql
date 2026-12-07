begin;

-- The coin ledger stores bigint amounts, while quest events store integers.
-- Convert at the capture boundary so level-up coin events do not break claims.
do $capture$
declare
  definition text;
  updated_definition text;
begin
  definition := pg_get_functiondef('public.bf_quest_capture_coin_gain()'::regprocedure);
  if position('new.amount::integer' in definition) > 0 then
    return;
  end if;
  updated_definition := replace(
    definition,
    'new.kind,new.amount,new.created_at',
    'new.kind,new.amount::integer,new.created_at'
  );
  if updated_definition = definition then
    raise exception 'Could not locate the quest coin-event amount conversion';
  end if;
  execute updated_definition;
end
$capture$;

-- Add the variant bonus to the authoritative quest claim so it shares the
-- milestone's transaction and cannot be awarded twice or separately.
do $patch$
declare
  definition text;
  updated_definition text;
begin
  definition := pg_get_functiondef('public.bf_quest_claim(text,text)'::regprocedure);
  if position('variant_reward' in definition) > 0 then
    raise exception 'Lifelong quest variant rewards are already installed';
  end if;

  updated_definition := replace(
    definition,
    'receipt jsonb;',
    'receipt jsonb;
  candidate public.bf_card_variants;
  base_card public.cards;
  variant_json jsonb;
  card_json jsonb;
  variant_reward jsonb;'
  );
  if updated_definition = definition then
    raise exception 'Could not locate quest claim receipt declaration';
  end if;
  definition := updated_definition;

  updated_definition := replace(
    definition,
    'receipt:=jsonb_build_object(''quest_id'',p_quest_id,',
    $award$
  if p_period='lifetime' and (step_value+1)%5=0 then
    select v.* into candidate
    from public.bf_crate_variant_pool pool
    join public.bf_card_variants v on v.id=pool.id
    where not exists (
      select 1 from public.bf_variant_ownership o
      where o.user_id=uid and o.variant_id=v.id
    )
      and public.bf_variant_parent(v.parent_identity) is not null
      and (v.parent_identity like 'animal:%' or exists(
        select 1 from public.cards existing where existing.discovery_identity=v.parent_identity
      ))
      and not coalesce(v.exclusive,false)
      and v.raid_event_id is null
      and v.room_raid_template_id is null
      and not coalesce(v.ranked_prize,false)
    order by random()
    limit 1
    for update of v skip locked;

    if candidate.id is null then
      insert into public.bf_ranked_inventory(user_id,variant_tokens)
      values(uid,1)
      on conflict(user_id) do update
        set variant_tokens=public.bf_ranked_inventory.variant_tokens+1;
      variant_reward:=jsonb_build_object('kind','variant_token','quantity',1);
    else
      base_card:=public.bf_ranked_base_card(uid,candidate.parent_identity);
      if candidate.discovered_at is null then
        update public.bf_card_variants
        set founder_id=uid,
            founder_username=(select p.username from public.profiles p where p.id=uid),
            discovered_at=clock_timestamp()
        where id=candidate.id and discovered_at is null;
      end if;
      perform public.bf_variant_add_copies(uid,candidate.id,1);
      variant_json:=public.bf_variant_info(candidate.id);
      card_json:=to_jsonb(base_card)||jsonb_build_object(
        'name',coalesce(base_card.shared_name,base_card.name)||' · '||candidate.label,
        'variant_id',candidate.id,
        'variant_label',candidate.label,
        'shared_image_path',candidate.image_path
      );
      variant_reward:=jsonb_build_object(
        'kind','variant','variant',variant_json,'card',card_json
      );
    end if;
  end if;
  receipt:=jsonb_build_object('quest_id',p_quest_id,
    $award$
  );
  if updated_definition = definition then
    raise exception 'Could not locate quest claim receipt creation';
  end if;
  definition := updated_definition;

  updated_definition := replace(
    definition,
    'update public.bf_quest_claims c set reward_receipt=receipt',
    $receipt$
  if variant_reward is not null then
    receipt:=receipt||jsonb_build_object('variant_reward',variant_reward);
  end if;
  update public.bf_quest_claims c set reward_receipt=receipt
    $receipt$
  );
  if updated_definition = definition then
    raise exception 'Could not locate quest claim receipt storage';
  end if;

  execute updated_definition;
end
$patch$;

notify pgrst,'reload schema';
commit;
