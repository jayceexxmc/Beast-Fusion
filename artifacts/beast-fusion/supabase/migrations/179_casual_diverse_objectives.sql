begin;

-- Keep the ranked objective distribution and guarantees; omit only category.
-- Existing matches and prepared offline sessions retain their saved schedules.
create or replace function public.bf_random_schedule() returns jsonb
language sql security definer set search_path=public,pg_temp as $$
  select jsonb_agg((challenge-'category')||jsonb_build_object('ranked',false) order by n)
  from jsonb_array_elements(public.bf_ranked_schedule()) with ordinality as turns(challenge,n);
$$;

create or replace function public.bf_casual_score(p_cards jsonb,p_challenge jsonb)
returns integer[] language plpgsql immutable set search_path=public,pg_temp as $$
declare points integer[]:=array_fill(0,array[jsonb_array_length(p_cards)]);
  c jsonb; best integer; i integer; biome text; elements jsonb; power_hit boolean;
begin
  elements:=case when jsonb_typeof(p_challenge->'biomes')='array'
    then p_challenge->'biomes' else jsonb_build_array(p_challenge->>'biome') end;
  select case when p_challenge->>'rank'='Highest' then max((x->>'power')::integer)
    else min((x->>'power')::integer) end into best from jsonb_array_elements(p_cards) x;
  for c in select value from jsonb_array_elements(p_cards) loop
    i:=(c->>'seat')::integer+1;
    for biome in select value from jsonb_array_elements_text(elements) loop
      if public.bf_card_matches(c,biome) then points[i]:=points[i]+1;end if;
    end loop;
    power_hit:=case when p_challenge->>'rank'='Range' then
      exists(select 1 from jsonb_array_elements(p_challenge->'powers') target where target::text=c->>'power')
      else (c->>'power')::integer=best end;
    points[i]:=points[i]+case when power_hit then 1 else 0 end+
      case when lower(c->>'rarity') in ('mythical','mythic') then 1 else 0 end;
  end loop;
  return points;
end $$;

-- The shared turn wrapper supplies the second element point and final double.
do $migration$
declare definition text; old_text text;
begin
  definition:=pg_get_functiondef('public.bf_score_turn(jsonb,jsonb,integer)'::regprocedure);
  old_text:='elements:=case when coalesce((p_challenge->>''ranked'')::boolean,false)'||chr(10)||
    '  then coalesce(p_challenge->''biomes'',jsonb_build_array(p_challenge->>''biome''))'||chr(10)||
    '  else jsonb_build_array(p_challenge->>''biome'') end;';
  if position(old_text in definition)=0 then raise exception 'Inspect the current turn scoring wrapper before applying';end if;
  execute replace(definition,old_text,
    'elements:=case when jsonb_typeof(p_challenge->''biomes'')=''array'' then p_challenge->''biomes'' else jsonb_build_array(p_challenge->>''biome'') end;');

  -- New casual schedules use the objective-aware strategy too. Preserve the
  -- legacy path for old casual snapshots and random selection for Easy bots.
  definition:=pg_get_functiondef('public.bf_choose_hand(jsonb,text,text,integer,jsonb,integer[],integer,numeric)'::regprocedure);
  old_text:='if not coalesce((p_schedule->(p_turn-1)->>''ranked'')::boolean,false) or p_difficulty=''easy'' then';
  if position(old_text in definition)=0 then raise exception 'Inspect the current bot strategy before applying';end if;
  execute replace(definition,old_text,
    'if (not coalesce((p_schedule->(p_turn-1)->>''ranked'')::boolean,false) and not ((p_schedule->(p_turn-1)) ? ''biomes'')) or p_difficulty=''easy'' then');
end $migration$;

create or replace function public.bf_rank_card_merit(c jsonb,ch jsonb,likely numeric)
returns numeric language sql immutable as $$
 select (select count(*) from jsonb_array_elements_text(coalesce(ch->'biomes',jsonb_build_array(ch->>'biome'))) e where public.bf_card_matches(c,e.value))+
 case when c->>'rarity'='mythical' then 1 else 0 end+
 case when coalesce((ch->>'ranked')::boolean,false) and ch->>'category' is not null
   and (c->>'category'='Fusion')=(ch->>'category'='Fusion') then 1 else 0 end+
 case when ch->>'rank'='Range' then case when exists(select 1 from jsonb_array_elements(ch->'powers')p where p::text=c->>'power') then 1 else 0 end
  when ch->>'rank'='Highest' then greatest(0,least(1,0.5+((c->>'power')::numeric-likely)/10))
  else greatest(0,least(1,0.5+(likely-(c->>'power')::numeric)/10)) end
$$;

notify pgrst,'reload schema';
commit;
