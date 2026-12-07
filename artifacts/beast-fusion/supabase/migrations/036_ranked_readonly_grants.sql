begin;
-- Supabase's default table grants were broader than the existing Ranked tests
-- expect. All legitimate Ranked writes already use authoritative definer RPCs.
revoke insert,update,delete on public.bf_ranked_wins,public.bf_ranked_inventory from public,anon,authenticated;
grant select on public.bf_ranked_wins,public.bf_ranked_inventory to authenticated;
commit;
