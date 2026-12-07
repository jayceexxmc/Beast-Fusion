begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $patch_shop$
declare
  v_definition text;
  v_old text:=$old$jsonb_build_object('id','draft_pack_16','name','16-card Draft Pack','description','Add 16 random cards to this run and your permanent collection.','cost',1000,'currency','coins','kind','draft_pack','purchased',false)$old$;
  v_new text:=$new$jsonb_build_object('id','draft_pack_16','name','16-card Draft Pack','description','One purchase per floor · price rises by 1,000 coins each floor.','cost',r.level*1000,'currency','coins','kind','draft_pack','purchased',false)$new$;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite shop refresh function is missing.';
  end if;

  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count=1 then
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  elsif v_count=0 and strpos(v_definition,'price rises by 1,000 coins each floor')>0
    and strpos(v_definition,'r.level*1000')>0 then
    null;
  else
    raise exception 'The expected fixed Draft Pack offer was not found exactly once.';
  end if;
end
$patch_shop$;

-- Existing active runs may have a fixed 1,000-coin offer saved from an earlier
-- shop refresh. Correct it without changing already-purchased packs or an
-- active Discount Ticket.
update public.bf_complex_roguelite_runs r
set shop=(
  select coalesce(jsonb_agg(
    case
      when offer->>'id'='draft_pack_16'
        and not coalesce((offer->>'purchased')::boolean,false)
        and coalesce(offer->>'currency','')='coins'
      then case
        when coalesce((offer->>'event_discount')::boolean,false) then
          jsonb_set(
            jsonb_set(offer,'{original_cost}',to_jsonb(r.level*1000),true),
            '{cost}',to_jsonb(floor((r.level*1000)::numeric/2)::integer),true
          )
        else jsonb_set(offer,'{cost}',to_jsonb(r.level*1000),true)
      end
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
    where offer->>'id'='draft_pack_16'
      and not coalesce((offer->>'purchased')::boolean,false)
  );

do $verify$
declare
  v_definition text;
begin
  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure)
    into v_definition;
  if strpos(v_definition,'r.level*1000')=0
    or strpos(v_definition,'price rises by 1,000 coins each floor')=0 then
    raise exception 'The floor-priced Draft Pack did not install.';
  end if;
  if exists(
    select 1
    from public.bf_complex_roguelite_runs r
    cross join lateral jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) offer
    where r.status in ('active','awaiting_life')
      and offer->>'id'='draft_pack_16'
      and not coalesce((offer->>'purchased')::boolean,false)
      and coalesce(offer->>'currency','')='coins'
      and (offer->>'cost')::integer <>
        case when coalesce((offer->>'event_discount')::boolean,false)
          then floor((r.level*1000)::numeric/2)::integer
          else r.level*1000
        end
  ) then
    raise exception 'An active Roguelite Draft Pack does not match its floor price.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
