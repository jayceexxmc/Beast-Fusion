begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

do $patch_shop$
declare
  v_definition text;
  v_old text:=$old$'cost',200-bargain_discount-ticket_discount,'base_cost',200-bargain_discount$old$;
  v_new text:=$new$'cost',125-bargain_discount-ticket_discount,'base_cost',125-bargain_discount$new$;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure)
  into v_definition;
  if v_definition is null then
    raise exception 'Roguelite shop refresh function is missing.';
  end if;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then
    raise exception 'Expected exactly one Fusion Pack price in the Roguelite shop function.';
  end if;
  execute replace(v_definition,v_old,v_new);
end
$patch_shop$;

update public.bf_complex_roguelite_relics
set description='The first time an allied card would be destroyed each battle, prevent its destruction.'
where id='guardian_angel';

update public.bf_complex_roguelite_runs r
set relics=(
  select coalesce(jsonb_agg(
    case when relic->>'id'='guardian_angel'
      then jsonb_set(
        relic,
        '{description}',
        to_jsonb('The first time an allied card would be destroyed each battle, prevent its destruction.'::text),
        true
      )
      else relic
    end order by ordinal
  ),'[]'::jsonb)
  from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb))
    with ordinality as relics(relic,ordinal)
),
updated_at=clock_timestamp()
where exists(
  select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic
  where relic->>'id'='guardian_angel'
);

update public.bf_complex_roguelite_runs r
set shop=(
  select coalesce(jsonb_agg(
    case
      when offer->>'id'='fusion_pack'
        and not coalesce((offer->>'purchased')::boolean,false)
      then jsonb_set(
        jsonb_set(
          case
            when coalesce((offer->>'event_discount')::boolean,false) then
              jsonb_set(
                offer,
                '{original_cost}',
                to_jsonb(
                  125
                  - case when exists(
                    select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic
                    where relic->>'id'='bargain_hunter'
                  ) then 5 else 0 end
                  - case when coalesce((offer->>'ticket_discount')::boolean,false) then 5 else 0 end
                ),
                true
              )
            else offer
          end,
          '{base_cost}',
          to_jsonb(
            125
            - case when exists(
              select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic
              where relic->>'id'='bargain_hunter'
            ) then 5 else 0 end
          ),
          true
        ),
        '{cost}',
        to_jsonb(
          case
            when coalesce((offer->>'event_discount')::boolean,false) then
              floor((
                125
                - case when exists(
                  select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic
                  where relic->>'id'='bargain_hunter'
                ) then 5 else 0 end
                - case when coalesce((offer->>'ticket_discount')::boolean,false) then 5 else 0 end
              )::numeric/2)::integer
            else
              125
              - case when exists(
                select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic
                where relic->>'id'='bargain_hunter'
              ) then 5 else 0 end
              - case when coalesce((offer->>'ticket_discount')::boolean,false) then 5 else 0 end
          end
        ),
        true
      )
      else offer
    end order by ordinal
  ),'[]'::jsonb)
  from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb))
    with ordinality as offers(offer,ordinal)
),
updated_at=clock_timestamp()
where r.status in ('active','awaiting_life')
  and exists(
    select 1 from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) offer
    where offer->>'id'='fusion_pack'
      and not coalesce((offer->>'purchased')::boolean,false)
  );

do $verify$
declare
  v_definition text;
begin
  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure)
  into v_definition;
  if strpos(v_definition,'''cost'',125-bargain_discount-ticket_discount')=0
    or strpos(v_definition,'''base_cost'',125-bargain_discount')=0 then
    raise exception 'The 125-RP Fusion Pack price did not install.';
  end if;
  if not exists(
    select 1 from public.bf_complex_roguelite_relics
    where id='guardian_angel'
      and description='The first time an allied card would be destroyed each battle, prevent its destruction.'
  ) then
    raise exception 'Guardian Angel description did not install.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
