begin;

alter table public.bf_minigame_weekly_prizes
  add column if not exists unowned_card jsonb;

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
    where not exists (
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

-- Preserve the current settlement function and insert the additional reward
-- after its top-100 prize loop, before the existing public announcement.
do $$
declare body text; needle text; replacement text;
begin
  body:=pg_get_functiondef('public.bf_minigame_weekly_settle()'::regprocedure);
  needle:='  perform public.bf_weekly_leaderboard_announce(';
  if strpos(body,needle)=0 then raise exception 'Unexpected minigame weekly settlement definition'; end if;
  if strpos(body,'minigame-week-beyond100:')>0 then raise exception 'Outside-top-100 reward loop already exists'; end if;

  replacement:=$patch$
  for e in select * from public.bf_minigame_weekly_entries
   where game=w.game and week_start=w.week_start and final_position>100 order by final_position loop
   insert into public.bf_inbox_messages(sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
     values(public.bf_minigame_weekly_board_title(w.game)||' Weekly',
     md5('minigame-week-beyond100:'||w.game||':'||w.week_start||':'||e.user_id)::uuid,'player',e.user_id,
     public.bf_minigame_weekly_board_title(w.game)||' weekly reward',
     'You placed #'||e.final_position||' for the Eastern week of '||w.week_start||'. Claim 5,000 Coins and one random active card you do not own.',
     jsonb_build_array(
      jsonb_build_object('kind','coins','quantity',5000,'name','Coins'),
      jsonb_build_object('kind','minigame_weekly_unowned_card','key',w.game,'quantity',1,'name','Random unowned card')
     ),
     jsonb_build_object('source','minigame_weekly','game',w.game,'week_start',w.week_start,
       'position',e.final_position,'reward_scope','outside_top_100')) returning id into mid;
   insert into public.bf_inbox_recipients(user_id,message_id) values(e.user_id,mid);
   insert into public.bf_minigame_weekly_prizes(game,week_start,user_id,position,coins,mythics,message_id)
    values(w.game,w.week_start,e.user_id,e.final_position,5000,0,mid);
   processed:=processed+1;
  end loop;

  perform public.bf_weekly_leaderboard_announce(
$patch$;
  execute replace(body,needle,replacement);
end
$$;

-- Make the player's own standings show the lower-tier reward without changing
-- any of the public top-100 prize rows.
do $$
declare body text; old text; replacement text;
begin
  body:=pg_get_functiondef('public.bf_minigame_weekly_state(text,date)'::regprocedure);
  old:='public.bf_youknow_weekly_reward(r.position)';
  if strpos(body,old)=0 then raise exception 'Unexpected minigame weekly state reward expression'; end if;
  replacement:='case when r.position>100 then jsonb_build_object(''coins'',5000,''mythics'',0,''unowned_cards'',1) else public.bf_youknow_weekly_reward(r.position) end';
  execute replace(body,old,replacement);
end
$$;

-- Add the claim-time card roll to the existing Inbox claim transaction.
do $$
declare body text; old text; replacement text;
begin
  body:=pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);
  old:='elsif g->>''kind''=''minigame_weekly_mythic'' then';
  if strpos(body,old)=0 then raise exception 'Unexpected weekly minigame Inbox claim branch'; end if;
  replacement:='elsif g->>''kind''=''minigame_weekly_unowned_card'' then
   if qty<>1 or not exists(select 1 from public.bf_minigame_weekly_prizes where user_id=uid and message_id=m.id and position>100 and coins=5000 and mythics=0) then
    raise exception ''Invalid weekly unowned-card reward quantity'';
   end if;
   perform public.bf_minigame_weekly_unowned_card_grant(uid,m.id);
  '||old;
  body:=replace(body,old,replacement);

  old:='if exists(select 1 from public.bf_minigame_weekly_prizes where user_id=uid and message_id=m.id) then
  result:=result||jsonb_build_object(''mythic_cards'',(select mythic_cards from public.bf_minigame_weekly_prizes where user_id=uid and message_id=m.id));
 end if;';
  if strpos(body,old)=0 then raise exception 'Unexpected weekly minigame Inbox reward response block'; end if;
  replacement:=old||'
 if exists(select 1 from public.bf_minigame_weekly_prizes where user_id=uid and message_id=m.id and unowned_card is not null) then
  result:=result||jsonb_build_object(''weekly_unowned_card'',(select unowned_card from public.bf_minigame_weekly_prizes where user_id=uid and message_id=m.id));
 end if;';
  execute replace(body,old,replacement);
end
$$;

commit;
