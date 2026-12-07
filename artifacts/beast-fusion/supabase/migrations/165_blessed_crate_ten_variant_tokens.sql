begin;

-- Change only the quantity for the existing 1/3 Blessed Crate token outcome.
-- Keep the reward receipt explicit so retries and older receipts stay accurate.
do $patch$
declare definition text;old text;replacement text;matches integer;
begin
 definition:=pg_get_functiondef('public.bf_bible_open_crate(uuid,uuid)'::regprocedure);

 old:='update public.bf_ranked_inventory set variant_tokens=variant_tokens+1 where user_id=p_user;';
 replacement:='update public.bf_ranked_inventory set variant_tokens=variant_tokens+10 where user_id=p_user;';
 matches:=(length(definition)-length(replace(definition,old,''))) / length(old);
 if matches<>1 then raise exception 'Expected exactly one Blessed Crate token grant, found %',matches;end if;
 definition:=replace(definition,old,replacement);

 old:='r:=jsonb_build_object(''outcome'',''variant_token'');';
 replacement:='r:=jsonb_build_object(''outcome'',''variant_token'',''variant_tokens'',10);';
 matches:=(length(definition)-length(replace(definition,old,''))) / length(old);
 if matches<>1 then raise exception 'Expected exactly one Blessed Crate token receipt, found %',matches;end if;
 definition:=replace(definition,old,replacement);

 execute definition;
end
$patch$;

commit;
