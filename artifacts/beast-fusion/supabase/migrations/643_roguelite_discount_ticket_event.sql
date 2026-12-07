begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

insert into public.bf_complex_roguelite_event_weights(event_id,weight,title,description)
values('discount_ticket',5,'Discount Ticket','You found a discount ticket. Your next shop purchase is half off.')
on conflict(event_id) do update set
  weight=excluded.weight,
  title=excluded.title,
  description=excluded.description;

update public.bf_complex_roguelite_event_weights
set weight=case event_id
  when 'nonexclusive_card' then 13
  when 'rogue_points' then 13
  when 'coins' then 10
  when 'cosmetic' then 8
  when 'pack' then 8
  when 'variant' then 7
  when 'bonus_life' then 6
  when 'card_restriction' then 6
  when 'coin_shield' then 5
  when 'trophy' then 5
  when 'fusion_cell' then 4
  when 'pet_pill' then 3
  when 'custom_voucher' then 3
  when 'optional_boss' then 4
  when 'discount_ticket' then 5
  else weight
end
where event_id in (
  'nonexclusive_card','rogue_points','coins','cosmetic','pack','variant','bonus_life',
  'card_restriction','coin_shield','trophy','fusion_cell','pet_pill','custom_voucher',
  'optional_boss','discount_ticket'
);

do $migration$
declare
  v_definition text;
  v_old_order text:=$old_order$event_order text[]:=array['nonexclusive_card','rogue_points','coins','cosmetic','pack','variant',
    'bonus_life','card_restriction','coin_shield','trophy','fusion_cell','pet_pill','custom_voucher','optional_boss'];$old_order$;
  v_new_order text:=$new_order$event_order text[]:=array['nonexclusive_card','rogue_points','coins','discount_ticket','cosmetic','pack','variant',
    'bonus_life','card_restriction','coin_shield','trophy','fusion_cell','pet_pill','custom_voucher','optional_boss'];$new_order$;
  v_old_case text:=$old_case$    when 'cosmetic' then
      select c.cosmetic_type,c.cosmetic_key,c.display_name into category,cosmetic_key,item_name$old_case$;
  v_new_case text:=$new_case$    when 'discount_ticket' then
      update public.bf_complex_roguelite_runs set
        upgrades=jsonb_set(upgrades,'{discount_ticket}','true'::jsonb,true),
        shop=(
          select coalesce(jsonb_agg(
            case
              when coalesce((offer->>'purchased')::boolean,false) then offer
              else jsonb_set(
                jsonb_set(
                  jsonb_set(offer,'{event_discount}','true'::jsonb,true),
                  '{original_cost}',offer->'cost',true
                ),
                '{cost}',to_jsonb(floor((offer->>'cost')::numeric/2)::integer),true
              )
            end order by ordinal
          ),'[]'::jsonb)
          from jsonb_array_elements(shop) with ordinality as offers(offer,ordinal)
        ),
        updated_at=clock_timestamp()
      where id=p_run;
      reward_text:='You found a discount ticket. Your next shop purchase is half off.';
    when 'cosmetic' then
      select c.cosmetic_type,c.cosmetic_key,c.display_name into category,cosmetic_key,item_name$new_case$;
  v_old_action text:=$old_action$else raise exception 'That shop item cannot be purchased.'; end if;

  elsif p_action='upgrade_card' then$old_action$;
  v_new_action text:=$new_action$else raise exception 'That shop item cannot be purchased.'; end if;

    if coalesce((r.upgrades->>'discount_ticket')::boolean,false) then
      update public.bf_complex_roguelite_runs set
        upgrades=jsonb_set(upgrades,'{discount_ticket}','false'::jsonb,true),
        shop=(
          select coalesce(jsonb_agg(
            case
              when offer->>'id'=item_id then offer-'event_discount'-'original_cost'
              when coalesce((offer->>'event_discount')::boolean,false) then
                jsonb_set(
                  offer-'event_discount'-'original_cost',
                  '{cost}',
                  case
                    when offer->>'id' in ('air_pack','earth_pack','water_pack','wild_pack','mythic_pack')
                      and not coalesce((offer->>'ticket_discount')::boolean,false)
                      and coalesce((offer->>'base_cost')::integer,0)>(offer->>'original_cost')::integer
                    then offer->'cost'
                    else offer->'original_cost'
                  end,
                  true
                )
              else offer
            end order by ordinal
          ),'[]'::jsonb)
          from jsonb_array_elements(shop) with ordinality as offers(offer,ordinal)
        ),
        updated_at=clock_timestamp()
      where id=r.id;
    end if;

  elsif p_action='upgrade_card' then$new_action$;
begin
  if (select coalesce(sum(weight),0) from public.bf_complex_roguelite_event_weights)<>100 then
    raise exception 'Roguelite event weights must total 100 percent after adding the Discount Ticket.';
  end if;

  select pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite event function was not found.';
  end if;
  if strpos(v_definition,v_old_order)>0 then
    v_definition:=replace(v_definition,v_old_order,v_new_order);
  elsif strpos(v_definition,v_new_order)=0 then
    raise exception 'The expected Roguelite event order was not found; refusing to patch a changed function.';
  end if;
  if strpos(v_definition,v_old_case)>0 then
    v_definition:=replace(v_definition,v_old_case,v_new_case);
  elsif strpos(v_definition,v_new_case)=0 then
    raise exception 'The expected Roguelite event branch was not found; refusing to patch a changed function.';
  end if;
  execute v_definition;

  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite action function was not found.';
  end if;
  if strpos(v_definition,v_old_action)>0 then
    v_definition:=replace(v_definition,v_old_action,v_new_action);
  elsif strpos(v_definition,v_new_action)=0 then
    raise exception 'The expected shop-purchase completion block was not found; refusing to patch a changed function.';
  end if;
  execute v_definition;
end
$migration$;

do $verify$
declare
  v_event_definition text;
  v_action_definition text;
begin
  select pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure)
    into v_event_definition;
  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure)
    into v_action_definition;
  if not exists(
    select 1 from public.bf_complex_roguelite_event_weights
    where event_id='discount_ticket' and weight=5
      and title='Discount Ticket'
      and description='You found a discount ticket. Your next shop purchase is half off.'
  ) then
    raise exception 'Discount Ticket event configuration did not persist.';
  end if;
  if strpos(v_event_definition,'discount_ticket')=0
    or strpos(v_event_definition,'original_cost')=0
    or strpos(v_event_definition,'You found a discount ticket.')=0 then
    raise exception 'Discount Ticket award behavior did not install.';
  end if;
  if strpos(v_action_definition,'discount_ticket')=0
    or strpos(v_action_definition,'original_cost')=0 then
    raise exception 'Discount Ticket purchase behavior did not install.';
  end if;
end
$verify$;

commit;
