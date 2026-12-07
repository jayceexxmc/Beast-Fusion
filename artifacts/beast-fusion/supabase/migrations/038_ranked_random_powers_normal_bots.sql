begin;
create or replace function public.bf_ranked_schedule() returns jsonb language plpgsql
security definer set search_path=public,pg_temp as $$
declare result jsonb:='[]';i integer;a integer;b integer;kind integer;biomes text[];powers jsonb;
 has_numbers boolean:=false;has_dual boolean:=false;slot integer;
begin
 for i in 1..6 loop
  a:=public.bf_random_int(3)+1;biomes:=array[(array['Air','Water','Earth'])[a]];
  if public.bf_random_int(2)=1 then
   b:=mod(a+public.bf_random_int(2),3)+1;biomes:=biomes||(array['Air','Water','Earth'])[b];has_dual:=true;
  end if;
  kind:=public.bf_random_int(6);powers:=null;
  if kind>=2 then
   select jsonb_agg(n order by n) into powers from
    (select n from generate_series(0,10)n order by public.bf_random_bytes(16) limit 3)x;
   has_numbers:=true;
  end if;
  result:=result||jsonb_build_array(jsonb_build_object('ranked',true,'biome',biomes[1],'biomes',to_jsonb(biomes),
   'rank',case kind when 0 then 'Highest' when 1 then 'Lowest' else 'Range' end,'powers',powers,
   'category',case when public.bf_random_int(2)=0 then 'Fusion' else 'Animal' end));
 end loop;
 -- Avoid entire Ranked games accidentally looking like Casual games.
 if not has_numbers then
  slot:=public.bf_random_int(6);
  select jsonb_agg(n order by n) into powers from
   (select n from generate_series(0,10)n order by public.bf_random_bytes(16) limit 3)x;
  result:=jsonb_set(result,array[slot::text,'rank'],'"Range"');
  result:=jsonb_set(result,array[slot::text,'powers'],powers);
 end if;
 if not has_dual then
  slot:=public.bf_random_int(6);
  select jsonb_agg(e) into powers from
   (select e from unnest(array['Air','Water','Earth'])e order by public.bf_random_bytes(16) limit 2)x;
  result:=jsonb_set(result,array[slot::text,'biomes'],powers);
  result:=jsonb_set(result,array[slot::text,'biome'],powers->0);
 end if;
 return result;
end $$;

create function public.bf_arena_normal_bots() returns trigger language plpgsql
security definer set search_path=public,pg_temp as $$
begin
 if new.status in ('active','waiting') then new.difficulty:='normal';end if;
 return new;
end $$;
revoke all on function public.bf_arena_normal_bots() from public,anon,authenticated;
create trigger bf_arena_normal_bots before insert or update on public.matches
 for each row execute function public.bf_arena_normal_bots();
create trigger bf_arena_normal_bots before insert or update on public.bf_rooms
 for each row execute function public.bf_arena_normal_bots();
update public.matches set difficulty='normal' where status='active' and difficulty<>'normal';
update public.bf_rooms set difficulty='normal',version=version+1 where status in ('active','waiting') and difficulty<>'normal';

create or replace function public.bf_online_action(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;previous text:=coalesce(nullif(current_setting('bf.ranked_mode',true),''),'false');
begin
 perform set_config('bf.ranked_mode',coalesce(p_payload->>'ranked','false'),true);
 begin
  result:=public.bf_online_action_pre_ranked(p_action,p_payload||jsonb_build_object('difficulty','normal'));
 exception when others then perform set_config('bf.ranked_mode',previous,true);raise;end;
 perform set_config('bf.ranked_mode',previous,true);return result;
end $$;
commit;
