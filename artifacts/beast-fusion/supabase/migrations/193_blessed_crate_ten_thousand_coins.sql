begin;
set local lock_timeout='5s';
do $patch$
declare definition text;matches integer;
begin
 definition:=pg_get_functiondef('public.bf_bible_open_crate(uuid,uuid)'::regprocedure);
 if position('''all_rewards''' in definition)=0 then raise exception 'All three Blessed Crate rewards must be enabled first';end if;
 matches:=(length(definition)-length(replace(definition,'3000','')))/4;
 if matches<>2 then raise exception 'Expected the Blessed Crate coin grant and receipt amount';end if;
 execute replace(definition,'3000','10000');
end $patch$;
-- Do not rewrite receipts or add coins to crates opened under the old rules.
notify pgrst,'reload schema';
commit;
