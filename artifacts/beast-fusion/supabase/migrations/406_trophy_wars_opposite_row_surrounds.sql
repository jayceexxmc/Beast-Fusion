begin;

create or replace function public.bf_trophy_wars_has_opposed_surrounders(
  p_state jsonb,
  p_victim_id text
)
returns boolean
language sql
immutable
set search_path=public,pg_temp
as $function$
  select exists (
    select 1
    from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) victim(value)
    join jsonb_array_elements(coalesce(p_state->'nodes','[]'::jsonb)) victim_node(value)
      on victim_node.value->>'id'=victim.value->>'node_id'
    where victim.value->>'id'=p_victim_id
      and coalesce((victim.value->>'hp')::integer,0)>0
      and exists (
        select 1
        from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) enemy(value)
        join jsonb_array_elements(coalesce(p_state->'nodes','[]'::jsonb)) enemy_node(value)
          on enemy_node.value->>'id'=enemy.value->>'node_id'
        where enemy.value->>'side'<>victim.value->>'side'
          and coalesce((enemy.value->>'hp')::integer,0)>0
          and (enemy_node.value->>'row')::integer < (victim_node.value->>'row')::integer
          and exists (
            select 1
            from jsonb_array_elements(coalesce(p_state->'edges','[]'::jsonb)) edge(value)
            where (edge.value->>0=victim.value->>'node_id' and edge.value->>1=enemy.value->>'node_id')
               or (edge.value->>1=victim.value->>'node_id' and edge.value->>0=enemy.value->>'node_id')
          )
      )
      and exists (
        select 1
        from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) enemy(value)
        join jsonb_array_elements(coalesce(p_state->'nodes','[]'::jsonb)) enemy_node(value)
          on enemy_node.value->>'id'=enemy.value->>'node_id'
        where enemy.value->>'side'<>victim.value->>'side'
          and coalesce((enemy.value->>'hp')::integer,0)>0
          and (enemy_node.value->>'row')::integer > (victim_node.value->>'row')::integer
          and exists (
            select 1
            from jsonb_array_elements(coalesce(p_state->'edges','[]'::jsonb)) edge(value)
            where (edge.value->>0=victim.value->>'node_id' and edge.value->>1=enemy.value->>'node_id')
               or (edge.value->>1=victim.value->>'node_id' and edge.value->>0=enemy.value->>'node_id')
          )
      )
  )
$function$;

revoke all on function public.bf_trophy_wars_has_opposed_surrounders(jsonb,text)
  from public,anon,authenticated;
grant execute on function public.bf_trophy_wars_has_opposed_surrounders(jsonb,text)
  to authenticated,service_role;

do $migration$
declare
  source_definition text;
  old_clause text:=chr(10)||'    )>=2;';
  new_clause text:=chr(10)||'    )>=2'
    ||chr(10)||'    and public.bf_trophy_wars_has_opposed_surrounders(p_state,victim.value->>''id'');';
begin
  select pg_get_functiondef('public.bf_trophy_wars_resolve_surrounds(jsonb)'::regprocedure)
    into source_definition;

  if length(source_definition)-length(replace(source_definition,old_clause,''))<>length(old_clause) then
    raise exception 'Could not find exactly one surround-count condition to update';
  end if;

  execute replace(source_definition,old_clause,new_clause);
end
$migration$;

commit;
