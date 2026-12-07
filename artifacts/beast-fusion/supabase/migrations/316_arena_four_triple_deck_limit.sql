begin;

create or replace function public.bf_triple_deck_guard()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare n integer;
begin
 select count(*) into n from unnest(new.card_ids)x join public.cards c on c.id=x
 where public.bf_variant_card(to_jsonb(c),new.owner_id)->>'tertiary_element' is not null;
 if n>4 then
  raise exception 'A deck can contain at most four triple-element cards (including repeated copies and equipped prize variants)';
 end if;
 return new;
end $$;

do $patch_deck_validation$
declare
 definition text;
 old_clause text:='is not null)>2 then raise exception ''Deck has more than two triple-element cards; repair it before playing'';end if;';
 new_clause text:='is not null)>4 then raise exception ''Deck has more than four triple-element cards; repair it before playing'';end if;';
begin
 definition:=pg_get_functiondef('public.bf_deck(uuid,uuid)'::regprocedure);
 if position(new_clause in definition)>0 then
  return;
 end if;
 if position(old_clause in definition)=0 then
  raise exception 'Could not find the current triple-element guard in bf_deck';
 end if;
 execute replace(definition,old_clause,new_clause);
end
$patch_deck_validation$;

commit;
