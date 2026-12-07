begin;

create or replace function public.bf_admin_catalog_filtered(
  p_kind text,
  p_search text,
  p_page integer,
  p_retired boolean,
  p_element text,
  p_rarity text
) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;total bigint;pattern text;
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 if p_kind is null or p_kind not in('animal','fusion','starter')
    or p_page is null or p_page<0 or p_page>100000
    or length(coalesce(p_search,''))>100 or p_retired is null then
   raise exception 'Invalid catalog filter';
 end if;
 if p_element is not null and p_element not in('Air','Water','Earth') then
   raise exception 'Choose a valid element filter';
 end if;
 if p_rarity is not null and p_rarity not in('common','uncommon','rare','epic','legendary','mythical') then
   raise exception 'Choose a valid rarity filter';
 end if;
 if p_kind<>'animal' and (p_element is not null or p_rarity is not null) then
   raise exception 'Element and rarity filters are only available for animals';
 end if;
 pattern:='%'||replace(replace(coalesce(p_search,''),'%',''),'_','')||'%';
 with items as(
  select a.id::text id,'animal:'||a.id::text identity,a.name,a.element,null::text secondary_element,a.power,a.rarity,a.art_seed,'Animal'::text category
   from public.bf_animal_catalog a where p_kind='animal'
  union all select f.id::text,f.identity,f.name,f.element,f.secondary_element,f.power,f.rarity,f.art_seed,'Fusion'
   from public.bf_discoveries f where p_kind='fusion' and f.kind='fusion'
  union all select s.identity,s.identity,s.name,s.element,null::text,s.power,'common',null::integer,'Animal'
   from public.bf_starter_species s where p_kind='starter'
 ),filtered as(
  select i.id,i.identity,coalesce(s.name,i.name) name,coalesce(s.element,i.element) element,i.secondary_element,
   coalesce(s.power,i.power) power,coalesce(s.rarity,i.rarity) rarity,i.art_seed,i.category,s.image_path shared_image_path,coalesce(s.retired,false) retired
   from items i left join public.bf_shared_defaults s using(identity)
   where coalesce(s.retired,false)=p_retired
    and coalesce(s.name,i.name) ilike pattern
    and (p_element is null or coalesce(s.element,i.element)=p_element)
    and (p_rarity is null or coalesce(s.rarity,i.rarity)=p_rarity)
 ),page as(select * from filtered order by name,id limit 40 offset p_page*40)
 select (select count(*) from filtered),coalesce((select jsonb_agg(to_jsonb(page)) from page),'[]') into total,result;
 return jsonb_build_object('entries',result,'total',total);
end $$;

revoke all on function public.bf_admin_catalog_filtered(text,text,integer,boolean,text,text) from public,anon,authenticated;
grant execute on function public.bf_admin_catalog_filtered(text,text,integer,boolean,text,text) to authenticated;

notify pgrst,'reload schema';
commit;
