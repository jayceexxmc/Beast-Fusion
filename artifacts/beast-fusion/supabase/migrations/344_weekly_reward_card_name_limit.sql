begin;

create or replace function public.bf_minigame_weekly_unowned_card_grant(p_user uuid, p_message uuid)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare award public.bf_minigame_weekly_prizes; animal record; card public.cards; card_json jsonb;
begin
  select * into award
  from public.bf_minigame_weekly_prizes
  where user_id=p_user and message_id=p_message
  for update;

  if award.message_id is null or award.position<=100 or award.coins<>5000 or award.mythics<>0 then
    raise exception 'Invalid outside-top-100 minigame reward';
  end if;
  if award.unowned_card is not null then return award.unowned_card; end if;

  perform pg_advisory_xact_lock(hashtextextended('minigame-weekly-unowned-card:'||p_user,0));

  for animal in
    select a.id,a.name,a.element,a.power,a.rarity,a.species,a.art_seed
    from public.bf_crate_animal_pool a
    where length(btrim(a.name)) between 1 and 40
      and not exists (
        select 1 from public.cards owned
        where owned.owner_id=p_user and owned.source_catalog_id=a.id and owned.copies>0
      )
    order by random()
  loop
    select * into card
    from public.cards owned
    where owned.owner_id=p_user and owned.source_catalog_id=animal.id
      and not owned.is_golden and not owned.is_monochrome and owned.standalone_variant_id is null
    for update;

    if found then
      if card.copies=0 then
        update public.cards set copies=1
        where id=card.id returning * into card;
        card_json:=to_jsonb(card);
        exit;
      end if;
      continue;
    end if;

    insert into public.cards(
      owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description
    ) values (
      p_user,animal.name,animal.element,animal.power,'Animal',animal.rarity,
      animal.id,animal.species,animal.art_seed,'A random unowned card reward from a weekly minigame leaderboard.'
    )
    on conflict (owner_id,source_catalog_id,is_golden,is_monochrome)
      where source_catalog_id is not null
      do nothing
    returning * into card;

    if found then
      card_json:=to_jsonb(card);
      exit;
    end if;
  end loop;

  if card_json is null then
    raise exception 'No eligible unowned card is available right now. Your entire reward remains in your Inbox; try again later.';
  end if;

  update public.bf_minigame_weekly_prizes
  set unowned_card=card_json
  where game=award.game and week_start=award.week_start and user_id=p_user;
  return card_json;
end
$$;
revoke all on function public.bf_minigame_weekly_unowned_card_grant(uuid,uuid) from public,anon,authenticated;

commit;
