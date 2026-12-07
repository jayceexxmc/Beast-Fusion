do $test$
declare
  definition text := pg_get_functiondef('public.bf_quest_claim(text,text)'::regprocedure);
  variant_delivery integer;
  receipt_save integer;
  profile_update integer;
  coin_credit integer;
  final_return integer;
begin
  variant_delivery := position('perform public.bf_variant_add_copies(uid,candidate.id,1);' in definition);
  receipt_save := position('update public.bf_quest_claims c set reward_receipt=receipt' in definition);
  profile_update := position('update public.profiles set total_xp=total_xp+reward_xp' in definition);
  coin_credit := position('perform public.bf_credit_coins(uid,' in definition);
  final_return := position('  return receipt;' in definition);

  if variant_delivery = 0 or receipt_save = 0 or profile_update = 0 or coin_credit = 0 or final_return = 0 then
    raise exception 'Quest claim is missing a required delivery, receipt, or account-reward step';
  end if;
  if not (variant_delivery < receipt_save and receipt_save < profile_update
      and profile_update < coin_credit and coin_credit < final_return) then
    raise exception 'Quest account locks must be acquired after variant delivery and receipt storage';
  end if;
end
$test$;
