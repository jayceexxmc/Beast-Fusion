begin;
create or replace function public.bf_special_catalog_changed()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_table_name='bf_card_variants' and tg_op='UPDATE' then
  if current_setting('bf.catalog_oracle_enabled',true)='true'
   and old.discovered_at is null and new.discovered_at is not null then
   perform set_config('bf.catalog_oracle_claimed_variants',
    (coalesce(nullif(current_setting('bf.catalog_oracle_claimed_variants',true),''),'[]')::jsonb
     ||jsonb_build_array(new.id))::text,true);
  end if;
  -- Founder-credit bookkeeping does not change any candidate pool.
  if (to_jsonb(old)-array['founder_id','founder_username','updated_at'])
    =(to_jsonb(new)-array['founder_id','founder_username','updated_at']) then return null;end if;
 end if;
 update public.bf_catalog_memory_revision set revision=revision+1 where singleton;
 return null;
end $$;
revoke all on function public.bf_special_catalog_changed() from public,anon,authenticated;
commit;
-- One table per short transaction avoids holding catalog DDL locks together.
begin;
set local lock_timeout='500ms';
create or replace trigger bf_variants_memory_changed after insert or update or delete on public.bf_card_variants
 for each row execute function public.bf_special_catalog_changed();
commit;
begin;
set local lock_timeout='500ms';
create or replace trigger bf_cosmetics_memory_changed after insert or update or delete on public.bf_cosmetic_catalog
 for each row execute function public.bf_special_catalog_changed();
commit;
