begin;

do $migration$
declare
  definition text;
  old_prize_availability text:= $old_prizes$
      case when p.item->>'key' <> 'animated_variant' then true else exists(
        select 1
        from public.bf_card_variants cv
        where cv.active
          and not cv.exclusive
          and not cv.ranked_prize
          and cv.raid_event_id is null
          and cv.room_raid_template_id is null
          and not public.bf_catalog_retired(cv.parent_identity)
          and (cv.parent_identity like 'animal:%' or exists(
            select 1 from public.cards base where base.discovery_identity=cv.parent_identity
          ))
          and (not coalesce((select art_only from public.bf_catalog_presentation where singleton),false)
            or cv.image_path is not null)
          and (
            lower(coalesce(cv.label,'')) ~ '(^|[^[:alpha:]])animated([^[:alpha:]]|$)'
            or right(lower(coalesce(cv.image_path,'')),4)='.gif'
          )
      ) end
$old_prizes$;
  new_prize_availability text:= $new_prizes$
      case
        when p.item->>'key'='animated_variant' then exists(
          select 1
          from public.bf_card_variants cv
          where cv.active
            and not cv.exclusive
            and not cv.ranked_prize
            and cv.raid_event_id is null
            and cv.room_raid_template_id is null
            and not public.bf_catalog_retired(cv.parent_identity)
            and (cv.parent_identity like 'animal:%' or exists(
              select 1 from public.cards base where base.discovery_identity=cv.parent_identity
            ))
            and (not coalesce((select art_only from public.bf_catalog_presentation where singleton),false)
              or cv.image_path is not null)
            and (
              lower(coalesce(cv.label,'')) ~ '(^|[^[:alpha:]])animated([^[:alpha:]]|$)'
              or right(lower(coalesce(cv.image_path,'')),4)='.gif'
            )
        )
        when p.item->>'key'='mythic_card' then exists(
          select 1 from public.bf_random_reward_animal_pool(null) eligible
          where eligible.rarity='mythical'
        )
        when p.item->>'key'='legendary_card' then exists(
          select 1 from public.bf_random_reward_animal_pool(null) eligible
          where eligible.rarity='legendary'
        )
        when p.item->>'key' in ('golden_card','monochrome_card') then exists(
          select 1 from public.bf_random_reward_animal_pool(null)
        )
        else true
      end
$new_prizes$;
  old_entry_eligibility text:= $old_entries$
            and (
              prize_key not in ('mythic_card','legendary_card','golden_card','monochrome_card')
              or exists(
                select 1
                from public.bf_active_animal_catalog active
                join public.bf_animal_catalog a on a.id=active.id
                where (
                  (prize_key='mythic_card' and a.rarity='mythical')
                  or (prize_key='legendary_card' and a.rarity='legendary')
                  or prize_key in ('golden_card','monochrome_card')
                )
              )
            )
$old_entries$;
  new_entry_eligibility text:= $new_entries$
            and (
              prize_key not in ('mythic_card','legendary_card','golden_card','monochrome_card')
              or exists(
                select 1
                from public.bf_random_reward_animal_pool(e.user_id) eligible
                where (
                  prize_key not in ('mythic_card','legendary_card')
                  or eligible.rarity=case prize_key
                    when 'mythic_card' then 'mythical'
                    else 'legendary'
                  end
                )
                and not exists(
                  select 1 from public.cards owned
                  where owned.owner_id=e.user_id
                    and owned.source_catalog_id=eligible.id
                    and owned.is_golden=(prize_key='golden_card')
                    and owned.is_monochrome=(prize_key='monochrome_card')
                    and owned.copies>=99
                )
              )
            )
$new_entries$;
  old_card_source text:= $old_source$
          select a.* into card_row
          from public.bf_active_animal_catalog active
          join public.bf_animal_catalog a on a.id=active.id
$old_source$;
  new_card_source text:= $new_source$
          select a.* into card_row
          from public.bf_random_reward_animal_pool(winner_id) eligible
          join public.bf_animal_catalog a on a.id=eligible.id
$new_source$;
  occurrences integer;
begin
  if to_regprocedure('public.bf_random_reward_animal_pool(uuid)') is null then
    raise exception 'Required public reward-pool function is missing';
  end if;

  select pg_get_functiondef('public.bf_weekly_raffle_prizes()'::regprocedure)
  into definition;
  occurrences:=(length(definition)-length(replace(definition,old_prize_availability,'')))
    / length(old_prize_availability);
  if occurrences<>1 then
    raise exception 'Unexpected raffle-prize availability definition: % matches',occurrences;
  end if;
  definition:=replace(definition,old_prize_availability,new_prize_availability);
  execute definition;

  select pg_get_functiondef('public.bf_weekly_raffle_settle()'::regprocedure)
  into definition;
  occurrences:=(length(definition)-length(replace(definition,old_entry_eligibility,'')))
    / length(old_entry_eligibility);
  if occurrences<>1 then
    raise exception 'Unexpected raffle winner-eligibility definition: % matches',occurrences;
  end if;
  definition:=replace(definition,old_entry_eligibility,new_entry_eligibility);

  occurrences:=(length(definition)-length(replace(definition,old_card_source,'')))
    / length(old_card_source);
  if occurrences<>1 then
    raise exception 'Unexpected raffle card-source definition: % matches',occurrences;
  end if;
  definition:=replace(definition,old_card_source,new_card_source);
  execute definition;

  if position('bf_random_reward_animal_pool(e.user_id)' in
      pg_get_functiondef('public.bf_weekly_raffle_settle()'::regprocedure))=0
    or position('bf_random_reward_animal_pool(winner_id)' in
      pg_get_functiondef('public.bf_weekly_raffle_settle()'::regprocedure))=0 then
    raise exception 'Raffle card eligibility did not retain the public reward pool';
  end if;
end
$migration$;

notify pgrst,'reload schema';
commit;
