begin;
-- Gift-claim assertions should not vary with the weekend reward calendar.
create or replace function public.bf_is_double_reward_weekend(p_at timestamptz default clock_timestamp())
returns boolean language sql immutable as $weekday$
  select false
$weekday$;

do $test$
declare admin uuid:=gen_random_uuid();u uuid:=gen_random_uuid();other uuid:=gen_random_uuid();later uuid:=gen_random_uuid();
  mid uuid;broadcast uuid;req uuid:=gen_random_uuid();payload jsonb;r jsonb;again jsonb;animal uuid;variant uuid;trophy uuid;
  variant_only_mid uuid;
 form_mid uuid;
  before_coins bigint;before_food integer;before_cells integer;before_unread integer;cid uuid;style text;denied boolean;
  before_parent_cards integer;
begin
 assert position('new.standalone_variant_id is not null' in
   pg_get_functiondef('public.bf_apply_golden_card_pull()'::regprocedure))>0,
   'Standalone variants must not be converted into Golden or Monochrome card stacks';
 insert into auth.users(id,email,raw_user_meta_data)
 select x,x||'@inbox.game.test',jsonb_build_object('username','InboxQA'||left(x::text,8)) from unnest(array[admin,u,other])x;
 insert into public.bf_admin_users(user_id) values(admin);
 insert into public.bf_animal_catalog(name,species,element,power,rarity,art_seed)
  values('Inbox Test Animal','Inbox Test Animal','Earth',0,'common',7201) returning id into animal;
  insert into public.bf_card_variants(parent_identity,label,created_by,create_request)
   values('animal:'||animal,'Inbox Test Variant',admin,gen_random_uuid()) returning id into variant;
  insert into public.bf_trophy_catalog(name,image_path)
   values('Inbox QA Trophy '||left(gen_random_uuid()::text,8),'catalog/inbox-qa.png') returning id into trophy;
 select key into style from public.bf_cosmetic_catalog order by key limit 1;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 perform set_config('bf.golden_roll_suppressed','on',true);
 select count(*) into before_unread from public.bf_inbox_recipients where user_id=u and read_at is null;
 payload:=jsonb_build_object('request_id',req,'audience','player','target_id',u,'title','Welcome gift','body','Plain <script>text</script>',
  'gifts',jsonb_build_array(
   jsonb_build_object('kind','coins','quantity',50),
   jsonb_build_object('kind','food','quantity',3),
   jsonb_build_object('kind','fusion_cells','quantity',2),
   jsonb_build_object('kind','card','quantity',1,'key',animal),
   jsonb_build_object('kind','cosmetic','quantity',1,'key',style),
   jsonb_build_object('kind','crate','quantity',1,'key','wild')));
 r:=public.bf_inbox_send(payload);mid:=(r->>'id')::uuid;
 assert(r->>'recipients')::int=1;
 assert(public.bf_inbox_send(payload)->>'already_applied')::boolean;
 denied:=false;begin perform public.bf_inbox_send(payload||'{"title":"Different"}');exception when others then denied:=true;end;
 assert denied;
 denied:=false;begin perform public.bf_inbox_send(payload||jsonb_build_object('request_id',gen_random_uuid(),'gifts','[{"kind":"coins","quantity":-1}]'::jsonb));exception when others then denied:=true;end;
 assert denied;
 broadcast:=(public.bf_inbox_send(jsonb_build_object('request_id',gen_random_uuid(),'audience','all','title','Broadcast','body','Hello','gifts','[]'::jsonb))->>'id')::uuid;
 insert into auth.users(id,email,raw_user_meta_data) values(later,later||'@inbox.game.test',jsonb_build_object('username','Later'||left(later::text,8)));
 assert not exists(select 1 from public.bf_inbox_recipients where user_id=later and message_id=broadcast);
 perform set_config('request.jwt.claim.sub',other::text,true);
 assert not exists(select 1 from jsonb_array_elements(public.bf_inbox_list()->'messages')x where x->>'id'=mid::text);
 denied:=false;begin perform public.bf_inbox_claim(mid);exception when others then denied:=true;end;assert denied;
 denied:=false;begin perform public.bf_inbox_read(mid);exception when others then denied:=true;end;assert denied;
 denied:=false;begin perform public.bf_inbox_send(payload);exception when others then denied:=true;end;assert denied;
 denied:=false;begin perform public.bf_inbox_sent();exception when others then denied:=true;end;assert denied;
 perform set_config('request.jwt.claim.sub',u::text,true);
 assert(public.bf_inbox_list()->>'unread')::int=before_unread+2;
 perform public.bf_inbox_read(mid);assert(public.bf_inbox_list()->>'unread')::int=before_unread+1;
 assert not exists(select 1 from jsonb_array_elements(public.bf_inbox_list()->'messages')x,jsonb_array_elements(x->'gifts')g where g ? 'template');
 insert into public.bf_wallets(user_id,balance) values(u,0) on conflict do nothing;
 insert into public.bf_care_wallets(user_id) values(u) on conflict do nothing;
 select balance into before_coins from public.bf_wallets where user_id=u;
 select food,fusion_cells into before_food,before_cells from public.bf_care_wallets where user_id=u;
 r:=public.bf_inbox_claim(mid);
 assert jsonb_array_length(r->'stored_crates')=1,'Inbox crate gift should be stored unopened';
 assert r->'stored_crates'->0->>'crate_key'='wild','Inbox crate gift should retain its type';
 assert(select balance=before_coins+50 from public.bf_wallets where user_id=u),'Inbox coin gift should be credited exactly';
 assert(select food=before_food+3 and fusion_cells=before_cells+2 from public.bf_care_wallets where user_id=u),'Inbox food and Fusion Cell gifts should be credited';
 assert exists(select 1 from public.bf_quest_events where user_id=u and event_kind='coins_gained' and amount=50),
  'Inbox coin gifts should be recorded for quest progress';
 assert exists(select 1 from public.cards where owner_id=u and source_catalog_id=animal),'Inbox card gift should be granted';
 assert exists(select 1 from public.bf_cosmetic_items where user_id=u and key=style and source_inbox=mid and card_id is null),'Inbox cosmetic gift should be recorded';
 assert(select quantity=1 from public.bf_crate_inventory where user_id=u and crate_key='wild'),'Inbox crate should be added unopened to inventory';
 perform public.bf_quest_record_event(u,'inbox-qa-bigint-amount','coins_gained','test',3000000000::bigint,clock_timestamp());
 assert exists(select 1 from public.bf_quest_events where user_id=u and event_key='inbox-qa-bigint-amount' and amount=3000000000),
  'Quest events should preserve bigint coin amounts';
 again:=public.bf_inbox_claim(mid);
 assert (again->>'already_applied')::boolean and again->'stored_crates'=r->'stored_crates';
 assert(select balance=before_coins+50 from public.bf_wallets where user_id=u);
  -- Admin gifts preserve each card finish, trophy form, and variant copies.
  perform set_config('request.jwt.claim.sub',admin::text,true);
  form_mid:=(public.bf_inbox_send(jsonb_build_object(
   'request_id',gen_random_uuid(),'audience','player','target_id',u,'title','Special card forms','body','',
   'gifts',jsonb_build_array(
    jsonb_build_object('kind','card','quantity',1,'key',animal,'finish','golden'),
    jsonb_build_object('kind','card','quantity',1,'key',animal,'finish','monochrome'),
    jsonb_build_object('kind','variant','quantity',2,'key',variant),
    jsonb_build_object('kind','trophy','quantity',2,'key',trophy,'form','invaluable'),
    jsonb_build_object('kind','trophy','quantity',3,'key',trophy,'form','monochrome')
   )))->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',u::text,true);
  r:=public.bf_inbox_claim(form_mid);
  assert exists(select 1 from public.cards where owner_id=u and source_catalog_id=animal and is_golden and not is_monochrome and copies=1);
  assert exists(select 1 from public.cards where owner_id=u and source_catalog_id=animal and is_monochrome and not is_golden and copies=1);
  assert(select quantity=5 and invaluable_quantity=2 and monochrome_quantity=3
   from public.bf_player_trophies where user_id=u and trophy_id=trophy);
  assert(select copies=2 from public.bf_variant_ownership where user_id=u and variant_id=variant);
  assert exists(select 1 from public.cards where owner_id=u and standalone_variant_id=variant);
  assert exists(select 1 from jsonb_array_elements(r->'gifts')g where g->>'kind'='card' and g->>'finish'='golden');
  assert exists(select 1 from jsonb_array_elements(r->'gifts')g where g->>'kind'='trophy' and g->>'form'='invaluable');
  assert exists(select 1 from jsonb_array_elements(r->'gifts')g where g->>'kind'='variant' and g->>'quantity'='2');
   perform set_config('request.jwt.claim.sub',admin::text,true);
   variant_only_mid:=(public.bf_inbox_send(jsonb_build_object(
    'request_id',gen_random_uuid(),'audience','player','target_id',u,
    'title','Already owned variant','body','',
    'gifts',jsonb_build_array(jsonb_build_object('kind','variant','quantity',1,'key',variant))
   ))->>'id')::uuid;
   perform set_config('request.jwt.claim.sub',u::text,true);
   select count(*) into before_parent_cards from public.cards
    where owner_id=u and standalone_variant_id is null
     and (discovery_identity='animal:'||animal::text or source_catalog_id=animal);
   r:=public.bf_inbox_claim(variant_only_mid);
   assert(select count(*)=before_parent_cards from public.cards
    where owner_id=u and standalone_variant_id is null
     and (discovery_identity='animal:'||animal::text or source_catalog_id=animal)),
    'Already-owned variant gifts do not add a parent card';
   assert(select count(*)=1 from public.cards where owner_id=u and standalone_variant_id=variant),
    'Already-owned variant gifts keep one playable variant card';
   again:=public.bf_inbox_claim(variant_only_mid);
   assert coalesce((again->>'already_applied')::boolean,false),
    'Variant-only Inbox retries remain idempotent';
 -- Preserve personalized identity and reject whole gifts on copy overflow.
 select id into cid from public.cards where owner_id=u and source_catalog_id=animal
  and not is_golden and not is_monochrome and standalone_variant_id is null;
 update public.cards set copies=99,image_path='qa/private.png',power=0 where id=cid;
 select balance into before_coins from public.bf_wallets where user_id=u;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 mid:=(public.bf_inbox_send(payload||jsonb_build_object('request_id',gen_random_uuid(),'gifts',jsonb_build_array(
  jsonb_build_object('kind','coins','quantity',10),jsonb_build_object('kind','card','key',animal,'quantity',1))))->>'id')::uuid;
 assert(select balance=before_coins from public.bf_wallets where user_id=u),'Sending an Inbox gift must not grant it before claim';
 perform set_config('request.jwt.claim.sub',u::text,true);
 denied:=false;begin perform public.bf_inbox_claim(mid);exception when others then denied:=true;end;
 assert denied,'Overflow claim unexpectedly succeeded; target='||coalesce(cid::text,'null')
  ||'; stacks='||coalesce((select jsonb_agg(jsonb_build_object('id',id,'copies',copies,'golden',is_golden,
    'monochrome',is_monochrome,'variant',standalone_variant_id))::text from public.cards
    where owner_id=u and source_catalog_id=animal),'[]')
  ||'; lookup filter='||strpos(pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure),'standalone_variant_id is null')::text;
 assert(select balance=before_coins from public.bf_wallets where user_id=u),
  format('Failed gift changed balance: before %s, actual %s',before_coins,(select balance from public.bf_wallets where user_id=u));
 assert(select claimed_at is null from public.bf_inbox_recipients where user_id=u and message_id=mid),
  format('Failed gift was marked claimed at %s',(select claimed_at from public.bf_inbox_recipients where user_id=u and message_id=mid));
 update public.cards set copies=98 where id=cid;
 perform public.bf_inbox_claim(mid);
 assert(select copies=99 and image_path='qa/private.png' and power=0 from public.cards where id=cid),
  'Claim must preserve card copies and private art: '||coalesce((select row(copies,image_path,power)::text from public.cards where id=cid),'card missing');
 perform set_config('request.jwt.claim.sub',admin::text,true);
 assert exists(select 1 from jsonb_array_elements(public.bf_inbox_sent()->'messages')x where (x->>'claimed_count')::int=1 and x->>'id'=mid::text);
 assert not has_table_privilege('authenticated','public.bf_inbox_recipients','INSERT');
 assert not has_table_privilege('authenticated','public.bf_inbox_messages','UPDATE');
 assert not has_function_privilege('anon','public.bf_inbox_claim(uuid)','EXECUTE');
  raise notice 'PASS: private/broadcast inbox, validation, once-only atomic gifts, card finishes, trophy forms, variants, free crates, copy/art preservation and server permissions.';
end $test$;
rollback;
