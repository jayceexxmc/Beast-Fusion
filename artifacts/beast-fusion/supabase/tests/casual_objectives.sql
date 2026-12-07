begin;
do $test$
declare schedule jsonb; challenge jsonb; i integer; numbers integer;
  cards jsonb:='[{"seat":0,"element":"Water","secondary_element":"Air","power":5,"rarity":"mythical","category":"Fusion"},{"seat":1,"element":"Air","power":9,"rarity":"common","category":"Animal"}]';
  target jsonb:='{"ranked":false,"biome":"Water","biomes":["Water","Air"],"rank":"Range","powers":[2,5,8],"category":"Fusion"}';
  hand jsonb:='[{"slot":0,"element":"Earth","power":0,"category":"Animal","rarity":"common"},{"slot":1,"element":"Earth","power":5,"category":"Fusion","rarity":"common"}]';
begin
  for i in 1..250 loop
    schedule:=public.bf_random_schedule();
    assert jsonb_array_length(schedule)=6, 'Six casual turns';
    assert exists(select 1 from jsonb_array_elements(schedule) c where c->>'rank'='Range'), 'Guaranteed number targets';
    assert exists(select 1 from jsonb_array_elements(schedule) c where jsonb_array_length(c->'biomes')=2), 'Guaranteed dual elements';
    for challenge in select value from jsonb_array_elements(schedule) loop
      assert challenge->>'ranked'='false' and not challenge ? 'category', 'No casual category objective';
      assert challenge->>'rank' in ('Range','Highest','Lowest'), 'Known Power objectives';
      assert challenge->>'biome'=challenge->'biomes'->>0, 'Primary element matches';
      if challenge->>'rank'='Range' then
        select count(distinct n::integer) into numbers from jsonb_array_elements_text(challenge->'powers') n where n::integer between 0 and 10;
        assert numbers=3 and jsonb_array_length(challenge->'powers')=3, 'Three distinct valid Power targets';
      end if;
    end loop;
  end loop;
  assert public.bf_score_turn(cards,target,1)=array[6,2], 'Casual: both elements, exact Power and Mythic, no category';
  assert public.bf_score_turn(cards,target,6)=array[12,4], 'Final turn double';
  assert public.bf_score_turn(cards,target||'{"ranked":true}',1)=array[7,2], 'Ranked retains category bonus';
  assert public.bf_score_turn(cards,'{"biome":"Water","rank":"Highest"}',1)=array[3,1], 'Legacy casual snapshots unchanged';
  assert public.bf_choose_hand(hand,'normal','1v1',1,jsonb_build_array(target),array[0,0],0,5)=1, 'Normal casual bot understands exact targets';
  assert public.bf_rank_card_merit(hand->0,target,5)=public.bf_rank_card_merit((hand->0)||'{"category":"Fusion"}',target,5), 'Casual bot ignores category';
end $test$;
rollback;
