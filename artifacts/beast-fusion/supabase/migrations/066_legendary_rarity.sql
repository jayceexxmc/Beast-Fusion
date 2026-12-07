begin;
alter table public.cards drop constraint bf_rarity_valid;
alter table public.cards add constraint bf_rarity_valid check(rarity in('common','uncommon','rare','epic','legendary','mythical'));
alter table public.bf_animal_catalog drop constraint bf_animal_catalog_rarity_check;
alter table public.bf_animal_catalog add constraint bf_animal_catalog_rarity_check check(rarity in('common','uncommon','rare','epic','legendary','mythical'));
alter table public.bf_shared_defaults drop constraint bf_shared_defaults_rarity_check;
alter table public.bf_shared_defaults add constraint bf_shared_defaults_rarity_check check(rarity in('common','uncommon','rare','epic','legendary','mythical'));
do $$
declare body text;sig text;old text;
begin
 foreach sig in array array['public.bf_admin_action(text,jsonb)','public.bf_admin_update_card(text,text,integer,text)'] loop
  body:=pg_get_functiondef(sig::regprocedure);
  old:='not in(''common'',''uncommon'',''rare'',''epic'',''mythical'')';
  if strpos(body,old)=0 then raise exception 'Unexpected rarity validator %',sig;end if;
  execute replace(body,old,'not in(''common'',''uncommon'',''rare'',''epic'',''legendary'',''mythical'')');
 end loop;
 body:=pg_get_functiondef('public.bf_fusion_traits()'::regprocedure);
 body:=replace(body,'array[''common'',''uncommon'',''rare'',''epic'',''mythical'']','array[''common'',''uncommon'',''rare'',''epic'',''legendary'',''mythical'']');
 body:=replace(body,',x->>''rarity''),4)',',x->>''rarity''),5)');
 body:=replace(body,'array[''common'',''uncommon'',''rare'',''epic'']','array[''common'',''uncommon'',''rare'',''epic'',''legendary'']');
 execute body;
 body:=pg_get_functiondef('public.bf_economy_state_base()'::regprocedure);
 execute replace(body,'array[''common'',''uncommon'',''rare'',''epic'',''mythical'']','array[''common'',''uncommon'',''rare'',''epic'',''legendary'',''mythical'']');
 -- Keep existing weighted-crate indices: Mythical is index 5, Legendary 6.
 -- Existing five-entry weights remain unchanged; new configured chance is zero.
 body:=pg_get_functiondef('public.bf_crate_config_before_ranked(text)'::regprocedure);
 body:=replace(body,'array[''common'',''uncommon'',''rare'',''epic'',''mythical'']','array[''common'',''uncommon'',''rare'',''epic'',''mythical'',''legendary'']');
 body:=replace(body,'k.rarity_weights[i]/100.0','coalesce(k.rarity_weights[i],0)/100.0');
 body:=replace(body,'end) order by i)','end) order by case i when 5 then 6 when 6 then 5 else i end)');
 execute body;
 body:=pg_get_functiondef('public.bf_crate_candidates(uuid,text,boolean)'::regprocedure);
 foreach sig in array array['a','c'] loop
  old:=format('coalesce(k.rarity_weights[array_position(array[''common'',''uncommon'',''rare'',''epic'',''mythical''],%s.rarity)],1)',sig);
  if strpos(body,old)=0 then raise exception 'Unexpected crate rarity weight';end if;
  body:=replace(body,old,format('case when k.rarity_weights is null then 1 else coalesce(k.rarity_weights[array_position(array[''common'',''uncommon'',''rare'',''epic'',''mythical'',''legendary''],%s.rarity)],0) end',sig));
 end loop;
 execute body;
 body:=pg_get_functiondef('public.bf_crate_draw(text,integer)'::regprocedure);
 body:=replace(body,'array[''common'',''uncommon'',''rare'',''epic'',''mythical'']','array[''common'',''uncommon'',''rare'',''epic'',''mythical'',''legendary'']');
 body:=replace(body,'for j in 1..5 loop','for j in 1..6 loop');
 body:=replace(body,'threshold+c.rarity_weights[j]','threshold+coalesce(c.rarity_weights[j],0)');
 execute body;
end $$;
-- Account-level milestones and all existing crate weight values are untouched.
notify pgrst,'reload schema';
commit;
