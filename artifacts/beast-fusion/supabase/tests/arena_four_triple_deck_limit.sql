begin;
do $test$
declare
 u uuid:=gen_random_uuid();
 triple_ids uuid[]:='{}';
 filler_ids uuid[]:='{}';
 card_id uuid;
 deck_row public.decks;
 power_value integer;
 i integer;
 denied boolean:=false;
begin
 insert into auth.users(id,email,raw_user_meta_data)
 values(u,'arena-four-triples-'||u||'@test.invalid','{"username":"ArenaTripleQA"}');
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('bf.golden_roll_suppressed','on',true);
 perform public.initialize_profile();
 perform set_config('bf.rank_reward_grant',u::text,true);

 -- Authorized fixture fusions cover the deck-wide cap without requiring five
 -- separate Mythic ingredient sets.
 for power_value in 0..4 loop
  insert into public.cards(owner_id,name,element,secondary_element,tertiary_element,power,category,rarity,copies,discovery_identity)
  values(u,'Triple fixture '||power_value,'Air','Water','Earth',power_value,'Fusion','mythical',1,'arena-four-triple:'||gen_random_uuid()::text)
  returning id into card_id;
  triple_ids:=array_append(triple_ids,card_id);
 end loop;
 for i in 1..8 loop
  power_value:=case when i=8 then 4 else i+3 end;
  insert into public.cards(owner_id,name,element,power,category,rarity,copies)
  values(u,'Arena filler '||i,'Air',power_value,'Animal','common',1)
  returning id into card_id;
  filler_ids:=array_append(filler_ids,card_id);
 end loop;
 perform set_config('bf.rank_reward_grant','',true);

 deck_row:=public.save_deck('Four triple cards',triple_ids[1:4]||filler_ids,null);
 assert jsonb_array_length(public.bf_deck(u,deck_row.id))=12;
 assert (select count(*)=4 from jsonb_array_elements(public.bf_deck(u,deck_row.id)) as cards(card)
  where card->>'tertiary_element' is not null);

 begin
  perform public.save_deck('Five triple cards',triple_ids||filler_ids[1:7],null);
  raise exception 'A deck with five triple-element cards was accepted';
 exception when raise_exception then
  if sqlerrm like '%four triple-element%' then denied:=true; else raise; end if;
 end;
 assert denied,'Saving a five-triple deck should fail';

 -- Exercise the authoritative match validator independently of the save trigger.
 execute 'alter table public.decks disable trigger bf_deck_triple_limit';
 deck_row:=public.save_deck('Five triple validation fixture',triple_ids||filler_ids[1:7],null);
 execute 'alter table public.decks enable trigger bf_deck_triple_limit';
 denied:=false;
 begin
  perform public.start_match('1v1','normal',deck_row.id);
  raise exception 'Match start accepted a five-triple deck';
 exception when raise_exception then
  if sqlerrm like '%more than four triple-element cards%' then denied:=true; else raise; end if;
 end;
 assert denied,'Match start should reject a deck with five triple-element cards';
end
$test$;
rollback;
