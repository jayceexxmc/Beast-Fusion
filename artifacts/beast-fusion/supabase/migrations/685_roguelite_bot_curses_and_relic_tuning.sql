begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $shop_price_patch$
declare
  v_definition text;
  v_old text:=$old$when 'lucky_purse' then 90 when 'protective_shell' then 90$old$;
  v_new text:=$new$when 'victory_dividend' then 75
      when 'lucky_purse' then 90 when 'protective_shell' then 90$new$;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite shop refresh function was not found.';
  end if;
  if strpos(v_definition,'''victory_dividend'' then 75')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not safely add Victory Dividend pricing to the Roguelite shop.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$shop_price_patch$;

do $bot_curse_patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_prepare_battle(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite battle preparation function was not found.';
  end if;
  if strpos(v_definition,'bot_curse_scaling')=0 then
    v_old:=$old$      join public.bf_animal_catalog catalog on catalog.id=a.id;
    end if;
    if jsonb_array_length(coalesce(enemy_deck,'[]'::jsonb))<16 then$old$;
    v_new:=$new$      join public.bf_animal_catalog catalog on catalog.id=a.id;
      -- bot_curse_scaling: only regular bots gain curses; Boss previews keep their existing relic count.
      select coalesce(jsonb_agg(jsonb_build_object(
        'id',curse.id,'name',curse.name,'description',curse.description
      ) order by curse.id),'[]'::jsonb)
      into cursed_relics
      from (
        select id,name,description
        from public.bf_complex_roguelite_relics
        where cursed
        order by gen_random_uuid()
        limit greatest(0,least(50,floor(r.level/50.0)::integer))
      ) curse;
    end if;
    if jsonb_array_length(coalesce(enemy_deck,'[]'::jsonb))<16 then$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not safely add floor-based curses to regular Roguelite bots.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$bot_curse_patch$;

update public.bf_complex_roguelite_relics
set description='The first enemy ability that targets an allied card each battle fails.'
where id='protective_shell';

update public.bf_complex_roguelite_runs r
set relics=(
    select coalesce(jsonb_agg(
      case when owned.relic->>'id'='protective_shell'
        then jsonb_set(owned.relic,'{description}',
          to_jsonb('The first enemy ability that targets an allied card each battle fails.'::text),true)
        else owned.relic
      end order by owned.ordinal
    ),'[]'::jsonb)
    from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) with ordinality owned(relic,ordinal)
  ),
  shop=(
    select coalesce(jsonb_agg(
      case
        when offer->>'kind'='relic' and offer->>'id'='victory_dividend'
          and not coalesce((offer->>'purchased')::boolean,false)
          then jsonb_set(offer,'{cost}',to_jsonb(75),true)
        when offer->>'kind'='relic' and offer->>'id'='protective_shell'
          then jsonb_set(offer,'{description}',
            to_jsonb('The first enemy ability that targets an allied card each battle fails.'::text),true)
        else offer
      end order by available.ordinal
    ),'[]'::jsonb)
    from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) with ordinality available(offer,ordinal)
  ),
  updated_at=clock_timestamp()
where r.status in ('active','awaiting_life')
  and (
    exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) owned
      where owned->>'id'='protective_shell')
    or exists(select 1 from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) offer
      where offer->>'kind'='relic' and offer->>'id' in ('victory_dividend','protective_shell'))
  );

do $verify$
declare
  v_shop text;
  v_prepare text;
  v_shell_description text;
begin
  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure) into v_shop;
  select pg_get_functiondef('public.bf_roguelite_prepare_battle(uuid)'::regprocedure) into v_prepare;
  select description into v_shell_description
  from public.bf_complex_roguelite_relics where id='protective_shell';

  if strpos(v_shop,'''victory_dividend'' then 75')=0
    or strpos(v_prepare,'bot_curse_scaling')=0
    or strpos(v_prepare,'floor(r.level/50.0)::integer')=0
    or strpos(v_prepare,'boss_preview:=public.bf_roguelite_boss_preview')=0
    or v_shell_description is distinct from
      'The first enemy ability that targets an allied card each battle fails.' then
    raise exception 'Roguelite relic pricing, Protective Shell wording, or bot curse scaling is incomplete.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
