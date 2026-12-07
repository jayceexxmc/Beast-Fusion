begin;

-- Fusion rarity is rolled server-side from all ingredient rarities. Common to
-- Epic always remain possible; Mythic joins the roll only when every parent is
-- Mythic. A lower result stays possible even when all ingredients are rare.
create or replace function public.bf_fusion_traits() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
 ingredients jsonb;
 mythics integer;
 elems text[];
 n integer;
 all_mythic boolean;
 max_tier integer;
 weights integer[]:=array[1,1,1,1,1];
 total_weight integer:=0;
 roll integer;
 cumulative integer:=0;
 chosen_tier integer:=0;
 idx integer;
 tier integer;
 rarity_name text;
 rarity_odds jsonb:='[]'::jsonb;
 ingredient jsonb;
begin
 if new.standalone_variant_id is not null then return new;end if;
 if tg_op='UPDATE' and new.recipe is not distinct from old.recipe and new.category=old.category then return new;end if;
 if new.category<>'Fusion' then
  if new.tertiary_element is not null then raise exception 'Triple elements require a special fusion or authorized prize variant';end if;
  return new;
 end if;
 if coalesce(current_setting('bf.rank_reward_grant',true),'')=new.owner_id::text then return new;end if;
 if jsonb_typeof(new.recipe->'parents') is distinct from 'array' then raise exception 'A fusion requires owned ingredients';end if;

 select jsonb_agg(public.bf_variant_card(to_jsonb(c),new.owner_id))
 into ingredients
 from public.cards c
 where c.owner_id=new.owner_id
  and c.id in(select value::uuid from jsonb_array_elements_text(new.recipe->'parents'));
 n:=coalesce(jsonb_array_length(ingredients),0);
 if n not in(2,3) then raise exception 'Two or three owned ingredients required';end if;

 select count(*) filter(where x->>'rarity'='mythical'),
  array_agg(distinct x->>'element' order by x->>'element')
 into mythics,elems from jsonb_array_elements(ingredients)x;
 all_mythic:=mythics=n;
 max_tier:=case when all_mythic then 4 else 3 end;

 -- Every eligible rarity starts with one ticket. Each ingredient adds four
 -- tickets to its own tier and one ticket to every lower tier. Mythic parents
 -- count as Epic for this roll unless every ingredient is Mythic.
 for ingredient in select value from jsonb_array_elements(ingredients) loop
  tier:=case ingredient->>'rarity'
   when 'uncommon' then 1
   when 'rare' then 2
   when 'epic' then 3
   when 'legendary' then 3
   when 'mythical' then 4
   else 0 end;
  tier:=least(tier,max_tier);
  for idx in 0..tier-1 loop
   weights[idx+1]:=weights[idx+1]+1;
  end loop;
  weights[tier+1]:=weights[tier+1]+4;
 end loop;
 for idx in 1..max_tier+1 loop
  total_weight:=total_weight+weights[idx];
 end loop;

 roll:=floor(random()*total_weight)::integer;
 cumulative:=0;
 for idx in 0..max_tier loop
  cumulative:=cumulative+weights[idx+1];
  if roll<cumulative then chosen_tier:=idx;exit;end if;
 end loop;
 new.rarity:=case chosen_tier
  when 1 then 'uncommon'
  when 2 then 'rare'
  when 3 then 'epic'
  when 4 then 'mythical'
  else 'common' end;

 for idx in 0..max_tier loop
  rarity_name:=case idx
   when 1 then 'uncommon'
   when 2 then 'rare'
   when 3 then 'epic'
   when 4 then 'mythical'
   else 'common' end;
  rarity_odds:=rarity_odds||jsonb_build_array(jsonb_build_object(
   'rarity',rarity_name,
   'weight',weights[idx+1],
   'percentage',round(weights[idx+1]::numeric*100/total_weight,2)
  ));
 end loop;

 new.tertiary_element:=null;
 if mythics>=2 then
  new.element:=elems[1];new.secondary_element:=elems[2];
  if n=3 and mythics=3 and cardinality(elems)=3 then new.tertiary_element:=elems[3];end if;
 end if;
 new.recipe:=new.recipe||jsonb_build_object('special',n=3,'ingredients',
  (select jsonb_agg(jsonb_build_object('id',x->>'id','name',x->>'name','element',x->>'element',
   'secondary_element',x->>'secondary_element','tertiary_element',x->>'tertiary_element','rarity',x->>'rarity'))
   from jsonb_array_elements(ingredients)x),
  'rarity_odds',rarity_odds);
 return new;
end $$;

notify pgrst,'reload schema';
commit;
