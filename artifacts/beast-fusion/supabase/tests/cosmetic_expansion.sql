begin;
do $$begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required';end if;end $$;
do $test$
declare u uuid:=gen_random_uuid();other_user uuid:=gen_random_uuid();c uuid;c2 uuid;i uuid;j jsonb;snap jsonb;failed boolean:=false;
begin
 assert(select count(*)=24 from public.bf_cosmetic_catalog where kind='border' and key in(
 'rocks','fire','galaxy-stars','clouds','ocean-waves','ice-crystals','picket-fence','chainmail','silver','hearts',
 'volcanic-stone','sunflowers','blazing-fire','rolling-waves','storm-clouds','crystal-shimmer','electric-storm',
 'meteor-shower','cosmic-drift','beating-hearts','molten-gold','silver-shine','enchanted-vines','northern-lights'));
 assert(select count(*)=40 from public.bf_cosmetic_catalog where kind='sticker' and key in(
 'knife','sparkles','dog-face','cat-face','fox-face','bear-face','rabbit-face','owl-face','panda-face','frog-face',
 'turtle-face','butterfly','bee','whale','octopus','dolphin','raindrop','cloud','sun','snowflake','flame','mountain',
 'rainbow-symbol','anchor','crown','diamond','shield','sword','feather','clover','flag-checkered','flag-rainbow',
 'flag-ocean','flag-sunrise','flag-forest','flag-us','flag-uk','flag-japan','flag-brazil','flag-canada'));
 assert(select count(*)=10 from public.bf_cosmetic_catalog where kind='name_color' and key like 'name-animated-%');
 assert(select kind='name_color' from public.bf_cosmetic_catalog where key='name-neon-green');
 insert into auth.users(id,email,raw_user_meta_data) values(u,u||'@cosmetic.test','{"username":"CosmeticQA"}'),
  (other_user,other_user||'@cosmetic.test','{"username":"OtherCosmeticQA"}');
 perform set_config('request.jwt.claim.sub',u::text,true);perform public.initialize_profile();
 select id,to_jsonb(cards) into c,snap from public.cards where owner_id=u order by id limit 1;
 select id into c2 from public.cards where owner_id=u and id<>c order by id limit 1;
 insert into public.bf_cosmetic_items(user_id,key,kind,source_exploration) values(u,'rocks','border',gen_random_uuid()) returning id into i;
 perform public.bf_cosmetic_move(i,c);
 assert(select card_id=c from public.bf_cosmetic_items where id=i);
 perform public.bf_cosmetic_move(i,c2);
 assert(select card_id=c2 from public.bf_cosmetic_items where id=i);
 perform public.bf_cosmetic_move(i,null);
 assert(select card_id is null from public.bf_cosmetic_items where id=i);
 assert(select to_jsonb(cards)=snap from public.cards where id=c);
 perform set_config('request.jwt.claim.sub',other_user::text,true);
 begin perform public.bf_cosmetic_move(i,c);exception when others then failed:=true;end;
 assert failed;
 raise notice 'PASS additive cosmetics: registered motifs/stickers/animated names, reusable equip/move/remove, ownership and unchanged card stats.';
end $test$;
rollback;
