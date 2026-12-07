begin;
do $test$
declare
 u uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 rid uuid;
 code text;
 failed boolean;
 i integer;
begin
 for i in 1..4 loop
  insert into auth.users(id,email,raw_user_meta_data)
  values(u[i],u[i]||'@youknow-ready.test',jsonb_build_object('username','ReadyQA'||i));
 end loop;

 -- Private rooms cannot start until each real player has readied up.
 perform set_config('request.jwt.claim.sub',u[1]::text,true);
 rid:=public.bf_mini_lobby('create','{"game":"youknow","capacity":2}');
 select r.code into code from public.bf_mini_rooms r where r.id=rid;
 perform set_config('request.jwt.claim.sub',u[2]::text,true);
 assert public.bf_mini_lobby('join',jsonb_build_object('code',code))=rid;
 perform set_config('request.jwt.claim.sub',u[1]::text,true);
 failed:=false;
 begin
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',rid));
 exception when others then
  failed:=sqlerrm like '%Every human player must ready up%';
 end;
 assert failed,'A private YouKnow room started before the host readied up';
 perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',rid));
 failed:=false;
 begin
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',rid));
 exception when others then
  failed:=sqlerrm like '%Every human player must ready up%';
 end;
 assert failed,'A private YouKnow room started while the other human was unready';
 perform set_config('request.jwt.claim.sub',u[2]::text,true);
 perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',rid));
 perform set_config('request.jwt.claim.sub',u[1]::text,true);
 perform public.bf_mini_lobby('start',jsonb_build_object('room_id',rid));
 assert (select status='preparing' from public.bf_mini_rooms where id=rid);
 delete from public.bf_mini_rooms where id=rid;

 -- The same explicit confirmation is required in public lobbies.
 perform set_config('request.jwt.claim.sub',u[1]::text,true);
 rid:=public.bf_mini_lobby('create_public','{"game":"youknow","capacity":2}');
 perform set_config('request.jwt.claim.sub',u[2]::text,true);
 assert public.bf_mini_lobby('join_public',jsonb_build_object('room_id',rid))=rid;
 perform set_config('request.jwt.claim.sub',u[1]::text,true);
 perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',rid));
 failed:=false;
 begin
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',rid));
 exception when others then
  failed:=sqlerrm like '%Every human player must ready up%';
 end;
 assert failed,'A public YouKnow room started while a human player was unready';
 perform set_config('request.jwt.claim.sub',u[2]::text,true);
 perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',rid));
 perform set_config('request.jwt.claim.sub',u[1]::text,true);
 perform public.bf_mini_lobby('start',jsonb_build_object('room_id',rid));
 assert (select status='preparing' from public.bf_mini_rooms where id=rid);
 delete from public.bf_mini_rooms where id=rid;

 -- In 2v2 rooms, all four human seats must explicitly be ready.
 perform set_config('request.jwt.claim.sub',u[1]::text,true);
 rid:=public.bf_mini_lobby('create','{"game":"youknow","mode":"teams","capacity":4}');
 for i in 2..4 loop
  perform set_config('request.jwt.claim.sub',u[i]::text,true);
  select r.code into code from public.bf_mini_rooms r where r.id=rid;
  assert public.bf_mini_lobby('join',jsonb_build_object('code',code))=rid;
 end loop;
 for i in 1..3 loop
  perform set_config('request.jwt.claim.sub',u[i]::text,true);
  perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',rid));
 end loop;
 perform set_config('request.jwt.claim.sub',u[1]::text,true);
 failed:=false;
 begin
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',rid));
 exception when others then
  failed:=sqlerrm like '%Every human player must ready up%';
 end;
 assert failed,'A 2v2 YouKnow room started while one human player was unready';
 perform set_config('request.jwt.claim.sub',u[4]::text,true);
 perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',rid));
 perform set_config('request.jwt.claim.sub',u[1]::text,true);
 perform public.bf_mini_lobby('start',jsonb_build_object('room_id',rid));
 assert (select status='preparing' from public.bf_mini_rooms where id=rid);
 delete from public.bf_mini_rooms where id=rid;

 -- Quick Match no longer creates or joins YouKnow rooms that auto-ready.
 failed:=false;
 begin
  perform public.bf_mini_lobby('quick_match','{"game":"youknow","capacity":2}');
 exception when others then
  failed:=sqlerrm like '%Quick Match is no longer available for YouKnow%';
 end;
 assert failed,'The legacy YouKnow Quick Match route still created an auto-ready room';

 -- A legacy unready search is neither auto-started nor returned to the worker.
 perform set_config('request.jwt.claim.sub',u[1]::text,true);
 rid:=public.bf_mini_lobby('create','{"game":"youknow","capacity":2}');
 update public.bf_mini_rooms set kind='quick',fill_at=clock_timestamp()-interval '1 second' where id=rid;
 assert not public.bf_mini_quick_start(rid,true),'A quick-room worker started an unready human';
 assert not public.bf_mini_pending() @> to_jsonb(array[rid]),'An unready legacy queue was sent to the worker';
 assert not exists(select 1 from jsonb_array_elements(public.bf_public_lobbies('youknow')) l where l->>'id'=rid::text),
  'An unsupported legacy YouKnow quick room remained discoverable';
 perform set_config('request.jwt.claim.sub',u[2]::text,true);
 failed:=false;
 begin
  perform public.bf_mini_lobby('join_public',jsonb_build_object('room_id',rid));
 exception when others then
  failed:=sqlerrm like '%YouKnow quick-match rooms are no longer available%';
 end;
 assert failed,'A player joined an unsupported legacy YouKnow quick room';
 raise notice 'PASS: YouKnow private, public and team rooms require every human player to ready; quick-match auto-ready and worker paths are blocked.';
end
$test$;
rollback;
