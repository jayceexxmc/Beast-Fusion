begin;
do $test$
declare body text;
begin
  -- Confirm the installed pgcrypto function is callable from the explicit
  -- schema the security-definer RPC uses.
  assert length(extensions.gen_random_bytes(8))=8;
  body:=pg_get_functiondef('public.bf_room_raid_action(text,jsonb)'::regprocedure);
  assert (length(body)-length(replace(body,'extensions.gen_random_bytes(8)','')))/length('extensions.gen_random_bytes(8)')=2;
  assert position('encode(gen_random_bytes(8)' in body)=0;
  raise notice 'PASS: raid room codes use extensions.gen_random_bytes in both create paths.';
end $test$;
rollback;
