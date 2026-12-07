-- Allow each authenticated client to observe updates to its own card copies.
-- Existing cards RLS remains authoritative; no public table or storage access is added.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'cards'
     ) then
    alter publication supabase_realtime add table public.cards;
  end if;
end $$;
