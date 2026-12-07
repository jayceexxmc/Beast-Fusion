begin;

-- Basic outlines are reusable for everyone, so they must not consume collectible reward rolls.
do $patch$
declare body text;old text;new text;
begin
 body:=pg_get_functiondef('public.bf_minigame_league_record()'::regprocedure);
 old:='select * into cosmetic from public.bf_cosmetic_catalog order by random() limit 1;';
 new:='select * into cosmetic from public.bf_cosmetic_catalog where not exclusive and key not in(''outline-black'',''outline-white'') order by random() limit 1;';
 if position(old in body)=0 then raise exception 'Unexpected minigame league cosmetic reward selection';end if;
 execute replace(body,old,new);

 body:=pg_get_functiondef('public.bf_reward_odds_pre_variants()'::regprocedure);
 old:='select count(*) into styles from public.bf_cosmetic_catalog where not exclusive;';
 new:='select count(*) into styles from public.bf_cosmetic_catalog where not exclusive and key not in(''outline-black'',''outline-white'');';
 if position(old in body)=0 then raise exception 'Unexpected cosmetic reward odds count';end if;
 body:=replace(body,old,new);

 old:='from(select kind,count(*) amount from public.bf_cosmetic_catalog where not exclusive group by kind) x;';
 new:='from(select kind,count(*) amount from public.bf_cosmetic_catalog where not exclusive and key not in(''outline-black'',''outline-white'') group by kind) x;';
 if position(old in body)=0 then raise exception 'Unexpected cosmetic reward odds grouping';end if;
 body:=replace(body,old,new);

 old:='A cosmetic bonus is independent of the exploration main find; every non-exclusive catalog style is equally likely conditional on that bonus.';
 new:='A cosmetic bonus is independent of the exploration main find; every eligible non-exclusive collectible style is equally likely conditional on that bonus. Free reusable name outlines are not reward drops.';
 if position(old in body)=0 then raise exception 'Unexpected cosmetic odds note';end if;
 body:=replace(body,old,new);
 execute body;
end $patch$;

notify pgrst,'reload schema';
commit;
