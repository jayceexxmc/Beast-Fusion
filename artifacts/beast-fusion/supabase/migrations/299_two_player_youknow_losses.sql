begin;
set local lock_timeout='5s';

do $patch$
declare
 definition text;
 loss_anchor constant text := $anchor$case when place>2 then -value$anchor$;
 loss_replacement constant text := $replacement$case when place>2 or (p_mode='solo' and p_capacity=2 and place=2) then -value$replacement$;
 outcome_anchor constant text := $anchor$'outcome',case when place<=2 then 'win' else 'loss' end$anchor$;
 outcome_replacement constant text := $replacement$'outcome',case when p_mode='solo' and p_capacity=2 then case when place=1 then 'win' else 'loss' end else case when place<=2 then 'win' else 'loss' end end$replacement$;
begin
 definition:=pg_get_functiondef('public.bf_youknow_results(jsonb,text,integer)'::regprocedure);
 if position(loss_anchor in definition)=0
   or length(definition)-length(replace(definition,loss_anchor,''))<>length(loss_anchor)
   or position(outcome_anchor in definition)=0
   or length(definition)-length(replace(definition,outcome_anchor,''))<>length(outcome_anchor) then
  raise exception 'Unexpected YouKnow coin settlement definition';
 end if;

 definition:=replace(definition,loss_anchor,loss_replacement);
 definition:=replace(definition,outcome_anchor,outcome_replacement);
 execute definition;
end
$patch$;

notify pgrst,'reload schema';
commit;
