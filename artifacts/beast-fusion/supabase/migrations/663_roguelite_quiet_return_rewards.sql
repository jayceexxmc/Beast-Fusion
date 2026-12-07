begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function public.bf_roguelite_roll_quiet_return(
  p_run uuid,
  p_battle uuid,
  p_reward_roll double precision default null
)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  r public.bf_complex_roguelite_runs;
  b public.bf_complex_roguelite_battles;
  reward_roll double precision;
  card_uuid uuid;
  card_name text;
  card_power integer;
  relic_reward jsonb;
  v_payload jsonb;
begin
  if p_reward_roll is not null and (p_reward_roll<0 or p_reward_roll>=1) then
    raise exception 'Quiet-return reward roll must be between 0 and 1.';
  end if;
  select * into b from public.bf_complex_roguelite_battles
    where id=p_battle and run_id=p_run for update;
  if not found then raise exception 'Roguelite event battle not found.'; end if;
  if b.event_rolled_at is not null then return b.event_payload; end if;

  select * into r from public.bf_complex_roguelite_runs where id=p_run for update;
  if not found then raise exception 'Roguelite run not found.'; end if;
  if r.status not in ('active','awaiting_life') then
    raise exception 'This run is no longer eligible for a quiet-return reward.';
  end if;
  reward_roll:=coalesce(p_reward_roll,random());

  if reward_roll<0.60 then
    select c.id,c.name,coalesce((r.card_modifiers->c.id::text->>'power')::integer,0)
      into card_uuid,card_name,card_power
    from unnest(r.deck_card_ids) deck(card_id)
    join public.cards c on c.id=deck.card_id and c.owner_id=r.user_id
    where coalesce((r.card_modifiers->c.id::text->>'power')::integer,0)<6
    order by gen_random_uuid()
    limit 1;

    if card_uuid is not null then
      update public.bf_complex_roguelite_runs
      set card_modifiers=jsonb_set(
            coalesce(card_modifiers,'{}'::jsonb),
            array[card_uuid::text],
            jsonb_set(
              coalesce(card_modifiers->card_uuid::text,'{}'::jsonb),
              '{power}',
              to_jsonb(card_power+1),
              true
            ),
            true
          ),
          updated_at=clock_timestamp()
      where id=p_run;
      v_payload:=jsonb_build_object(
        'id','quiet_return_power',
        'type','power_upgrade',
        'title','A Little Stronger',
        'description',card_name||' gained +1 Power for this run.',
        'choices','[]'::jsonb
      );
    else
      select jsonb_build_object('id',relic.id,'name',relic.name,'description',relic.description)
        into relic_reward
      from public.bf_complex_roguelite_relics relic
      where not relic.cursed
        and not exists(
          select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) owned
          where owned->>'id'=relic.id
        )
      order by gen_random_uuid()
      limit 1;

      if relic_reward is not null then
        v_payload:=jsonb_build_object(
          'id','quiet_return_relic',
          'type','relic_offer',
          'title','A Relic Found',
          'description','Every card in your active deck has reached its Power-upgrade limit. Would you like to accept this relic?',
          'relic_reward',relic_reward,
          'choices',jsonb_build_array(
            jsonb_build_object('id','accept_relic','title','Accept relic'),
            jsonb_build_object('id','decline_relic','title','Decline relic')
          )
        );
      else
        v_payload:=jsonb_build_object(
          'id','quiet_return_none',
          'type','quiet_return',
          'title','A Quiet Return',
          'description','Every card has reached its Power-upgrade limit, and no new relics were available.',
          'choices','[]'::jsonb
        );
      end if;
    end if;
  else
    v_payload:=jsonb_build_object(
      'id','quiet_return_none',
      'type','quiet_return',
      'title','A Quiet Return',
      'description','Nothing eventful occurred as you returned to the Shop.',
      'choices','[]'::jsonb
    );
  end if;

  v_payload:=v_payload||jsonb_build_object('roll',reward_roll,'battle_id',p_battle);
  update public.bf_complex_roguelite_battles
    set event_id=null,
        event_payload=v_payload,
        event_rolled_at=clock_timestamp()
    where id=p_battle;
  update public.bf_complex_roguelite_runs
    set event=v_payload,updated_at=clock_timestamp()
    where id=p_run;
  return v_payload;
end
$$;

revoke all on function public.bf_roguelite_roll_quiet_return(uuid,uuid,double precision)
  from public,anon,authenticated;

do $patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure);
  v_old:=$old$  if (won and not b.optional_boss) or (not won and next_status='complete' and not b.optional_boss) then
    event_result:=public.bf_roguelite_roll_event(r.id,b.id);
  end if;$old$;
  v_new:=$new$  if (won and not b.optional_boss) or (not won and next_status='complete' and not b.optional_boss) then
    event_result:=public.bf_roguelite_roll_event(r.id,b.id);
  elsif next_status in ('active','awaiting_life') then
    event_result:=public.bf_roguelite_roll_quiet_return(r.id,b.id);
  end if;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then
    raise exception 'The expected Roguelite event settlement branch was not found exactly once.';
  end if;
  execute replace(v_definition,v_old,v_new);

  v_definition:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  v_old:=$old$  if r.status='awaiting_life' and p_action<>'forfeit_run' then
    raise exception 'Retry or forfeit this battle before changing your run.';
  end if;$old$;
  v_new:=$new$  if r.status='awaiting_life' and p_action<>'forfeit_run'
    and not (p_action='choose_event' and r.event->>'id'='quiet_return_relic') then
    raise exception 'Retry or forfeit this battle before changing your run.';
  end if;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then
    raise exception 'The expected Roguelite life-state action guard was not found exactly once.';
  end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$    if r.event is null or r.event->>'id'<>'optional_boss' then raise exception 'There is no optional Boss event waiting for a choice.'; end if;$old$;
  v_new:=$new$    if r.event is null then raise exception 'There is no event waiting for a choice.'; end if;
    if r.event->>'id'='quiet_return_relic' then
      if event_choice='accept_relic' then
        item_id:=r.event->'relic_reward'->>'id';
        select jsonb_build_object(
          'id',relic.id,'name',relic.name,'description',relic.description,
          'cursed',false,'locked',false
        ) into item
        from public.bf_complex_roguelite_relics relic
        where relic.id=item_id and not relic.cursed;
        if item is null then raise exception 'That relic is no longer available.'; end if;
        if exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) owned
          where owned->>'id'=item_id) then
          raise exception 'That relic is already part of this run.';
        end if;
        update public.bf_complex_roguelite_runs
          set relics=coalesce(relics,'[]'::jsonb)||jsonb_build_array(item),
              updated_at=clock_timestamp()
          where id=r.id;
        event_choice:='skip_boss_event';
      elsif event_choice='decline_relic' then
        event_choice:='skip_boss_event';
      else
        raise exception 'Accept or decline the offered relic.';
      end if;
    elsif r.event->>'id'<>'optional_boss' then
      raise exception 'There is no event waiting for a choice.';
    end if;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then
    raise exception 'The expected Roguelite event-choice branch was not found exactly once.';
  end if;
  execute replace(v_definition,v_old,v_new);
end
$patch$;

do $verify$
declare
  v_settle text;
  v_action text;
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure) into v_settle;
  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure) into v_action;
  if strpos(v_settle,'bf_roguelite_roll_quiet_return')=0
    or strpos(v_action,'quiet_return_relic')=0
    or strpos(v_action,'accept_relic')=0
    or strpos(v_action,'decline_relic')=0 then
    raise exception 'Roguelite quiet-return reward flow did not install completely.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
