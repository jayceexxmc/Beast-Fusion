begin;

create or replace function public.bf_care_level_odds() returns jsonb
language sql immutable set search_path=public,pg_temp as $$
 select jsonb_build_array(
  jsonb_build_object('kind','fusion_cell','chance',10,'amount',1),
  jsonb_build_object('kind','crate','chance',22.5,'amount',1),
  jsonb_build_object('kind','account_xp','chance',22.5,'amount',250),
  jsonb_build_object('kind','coins','chance',22.5,'amount',250),
  jsonb_build_object('kind','card','chance',22.5,'amount',1));
$$;

do $patch$
declare
 body text:=pg_get_functiondef('public.bf_care_level_loot(uuid,uuid)'::regprocedure);
 old_bounds text[]:=array['if roll<100 then','elsif roll<175 then','elsif roll<250 then','elsif roll<325 then'];
 new_bounds text[]:=array['if roll<40 then','elsif roll<130 then','elsif roll<220 then','elsif roll<310 then'];
 old_hits integer;
 new_hits integer;
 i integer;
begin
 old_hits:=(position(old_bounds[1] in body)>0)::integer
  +(position(old_bounds[2] in body)>0)::integer
  +(position(old_bounds[3] in body)>0)::integer
  +(position(old_bounds[4] in body)>0)::integer;
 new_hits:=(position(new_bounds[1] in body)>0)::integer
  +(position(new_bounds[2] in body)>0)::integer
  +(position(new_bounds[3] in body)>0)::integer
  +(position(new_bounds[4] in body)>0)::integer;
 if old_hits=4 and new_hits=0 then
  for i in 1..4 loop
   if (length(body)-length(replace(body,old_bounds[i],'')))/length(old_bounds[i])<>1 then
    raise exception 'Expected one Care Den level reward boundary: %',old_bounds[i];
   end if;
   body:=replace(body,old_bounds[i],new_bounds[i]);
  end loop;
  execute body;
 elsif old_hits=0 and new_hits=4 then
  null;
 else
  raise exception 'Unexpected Care Den level reward boundaries (old %, new %)',old_hits,new_hits;
 end if;
end
$patch$;

notify pgrst,'reload schema';
commit;
