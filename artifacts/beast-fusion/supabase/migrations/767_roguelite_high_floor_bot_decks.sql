begin;
set local lock_timeout = '5s';
set local statement_timeout = '90s';

create or replace function public.bf_roguelite_high_floor_tier(p_roll double precision)
returns integer
language sql
immutable
parallel safe
set search_path = public, pg_temp
as $$
  select case
    when p_roll < 0.15 then 1
    when p_roll < 0.30 then 2
    when p_roll < 0.30 + (0.70 / 3.0) then 3
    when p_roll < 0.30 + (2.0 * 0.70 / 3.0) then 4
    else 5
  end
$$;
revoke all on function public.bf_roguelite_high_floor_tier(double precision)
  from public, anon, authenticated;

do $high_floor_bots$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Rogue Run encounter generator was not found.';
  end if;

  if position('roguelite_high_floor_bot_decks_767' in v_definition) = 0 then
    v_old := 'v_role text; v_theme integer; v_preview jsonb; v_fusion_available boolean; v_rp_only boolean;';
    v_new := v_old || ' v_high_floor boolean;';
    v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
    if v_count <> 1 then
      raise exception 'Could not safely add the high-floor deck flag.';
    end if;
    v_definition := replace(v_definition, v_old, v_new);

    v_old := 'v_tier:=case when v_is_boss then 5 else 1+floor(random()*5)::integer end;';
    v_new := 'v_tier:=case when v_is_boss then 5 when v_run.level>40 then public.bf_roguelite_high_floor_tier(random()) else 1+floor(random()*5)::integer end;';
    v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
    if v_count <> 1 then
      raise exception 'Could not safely set the post-Floor-40 opponent difficulty range.';
    end if;
    v_definition := replace(v_definition, v_old, v_new);

    v_old := $old$
v_my_count:=case when v_is_boss then 4 else case when v_run.level>10 then
        least(4,2+floor((v_tier-1)/2.0)::integer) else case when v_tier>=4 then 1 else 0 end end end;
      -- Reserve the advertised Mythicals; fill the rest with a weighted theme.
      with eligible as (
        select a.*,catalog.complex_ability_id ability_id
        from public.bf_active_animal_catalog a join public.bf_animal_catalog catalog on catalog.id=a.id
        join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
        where catalog.complex_ability_id is not null and not coalesce(sd.exclusive,false)
          and public.bf_roguelite_card_has_art(a.id)
      ), mythics as (
        select * from eligible where rarity='mythical'
        order by case when ability_id=any(v_boss.ability_ids) then 0 else 1 end,random() limit v_my_count
      ), others as (
        select * from eligible where rarity<>'mythical'
        order by
          case when ability_id=any(v_boss.ability_ids) then 0 else 1 end,
          case when v_tier>=4 and rarity in ('rare','epic','legendary') then 0
            when v_tier<=2 and rarity in ('common','uncommon','rare') then 0 else 1 end,random()
        limit 16-(select count(*) from mythics)
      ), picked as (select * from mythics union all select * from others)
      select coalesce(jsonb_agg(jsonb_build_object('cardId',id::text,'name',name,'rarity',rarity,
        'elements',jsonb_build_array(element),'abilityId',ability_id,'category','Animal')
        order by case when rarity='mythical' then 1 else 0 end,random()),'[]'::jsonb)
      into v_cards from picked;
$old$;
    v_new := $new$
v_high_floor:=not v_is_boss and v_run.level>40 and v_tier>=3;
      v_my_count:=case when v_is_boss then 4 when v_high_floor then 4
        when v_run.level>10 then least(4,2+floor((v_tier-1)/2.0)::integer)
        when v_tier>=4 then 1 else 0 end;
      -- roguelite_high_floor_bot_decks_767: Challenging+ decks reserve 4 Mythicals, 5 Epics, and 5 Legendaries.
      with eligible as (
        select a.*,catalog.complex_ability_id ability_id
        from public.bf_active_animal_catalog a join public.bf_animal_catalog catalog on catalog.id=a.id
        join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
        where catalog.complex_ability_id is not null and not coalesce(sd.exclusive,false)
          and public.bf_roguelite_card_has_art(a.id)
      ), mythics as (
        select * from eligible where rarity='mythical'
        order by case when ability_id=any(v_boss.ability_ids) then 0 else 1 end,random() limit v_my_count
      ), epics as (
        select * from eligible where v_high_floor and rarity='epic'
        order by case when ability_id=any(v_boss.ability_ids) then 0 else 1 end,random()
        limit case when v_high_floor then 5 else 0 end
      ), legendaries as (
        select * from eligible where v_high_floor and rarity='legendary'
        order by case when ability_id=any(v_boss.ability_ids) then 0 else 1 end,random()
        limit case when v_high_floor then 5 else 0 end
      ), others as (
        select e.* from eligible e
        where e.rarity<>'mythical'
          and not exists(select 1 from epics selected where selected.id=e.id)
          and not exists(select 1 from legendaries selected where selected.id=e.id)
        order by
          case when v_high_floor and e.rarity in ('common','uncommon','rare') then 0
            when v_high_floor then 1
            when e.ability_id=any(v_boss.ability_ids) then 0 else 1 end,
          case when v_high_floor and e.ability_id=any(v_boss.ability_ids) then 0
            when not v_high_floor and v_tier>=4 and e.rarity in ('rare','epic','legendary') then 0
            when not v_high_floor and v_tier<=2 and e.rarity in ('common','uncommon','rare') then 0
            else 1 end,random()
        limit 16-(select count(*) from mythics)-(select count(*) from epics)-(select count(*) from legendaries)
      ), picked as (
        select * from mythics union all select * from epics
        union all select * from legendaries union all select * from others
      )
      select coalesce(jsonb_agg(jsonb_build_object('cardId',id::text,'name',name,'rarity',rarity,
        'elements',jsonb_build_array(element),'abilityId',ability_id,'category','Animal')
        order by case when v_high_floor and rarity in ('common','uncommon','rare') then 0
          when v_high_floor then 1 when rarity='mythical' then 2 else 1 end,random()),'[]'::jsonb)
      into v_cards from picked;
$new$;
    v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
    if v_count <> 1 then
      raise exception 'Could not safely add the high-rarity bot deck composition.';
    end if;
    v_definition := replace(v_definition, v_old, v_new);

    execute v_definition;
  end if;
end
$high_floor_bots$;

-- Unselected high-floor previews are regenerated with the new rarity/difficulty rules.
delete from public.bf_roguelite_encounter_sets s
using public.bf_complex_roguelite_runs r
where r.id = s.run_id
  and r.status = 'active'
  and r.level > 40
  and s.level = r.level
  and s.selected_id is null;

commit;
