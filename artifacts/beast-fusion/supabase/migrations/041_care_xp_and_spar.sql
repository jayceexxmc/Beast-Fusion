begin;
-- Preserve existing card XP and levels; increase only the Care Den base
-- threshold, retaining its +50-per-level curve and manual claim cap.
alter table public.bf_companions drop constraint bf_companions_check;
alter table public.bf_companions add constraint bf_companions_check
 check(xp>=0 and xp<=200+(level-1)*50);
do $$declare sig text; d text;begin
 foreach sig in array array['public.bf_care_tick()','public.bf_care_state()','public.bf_care_action(text,jsonb)'] loop
  d:=pg_get_functiondef(sig::regprocedure);
  if position('100+(' in d)=0 then raise exception 'Unexpected Care Den XP definition: %',sig;end if;
  d:=replace(replace(d,'100+(level-1)*50','200+(level-1)*50'),'100+(p.level-1)*50','200+(p.level-1)*50');
  if sig='public.bf_care_action(text,jsonb)' then
   if position('roll>=4 then 25 else -10' in d)=0 then raise exception 'Unexpected spar reward definition';end if;
   d:=replace(d,'roll>=4 then 25 else -10','roll>=4 then 50 else -10');
  end if;
  if position('100+(' in d)>0 then raise exception 'Unconverted Care Den threshold: %',sig;end if;
  execute d;
 end loop;
 d:=pg_get_functiondef('public.bf_reward_odds_pre_variants()'::regprocedure);
 if position('''win_card_xp'',25' in d)=0 then raise exception 'Unexpected spar odds definition';end if;
 execute replace(d,'''win_card_xp'',25','''win_card_xp'',50');
end $$;
commit;
