begin;

do $release$
declare
  highest_number integer;
  sequence_value bigint;
  sequence_called boolean;
  assigned_number integer;
begin
  -- Preserve any already-published or administrator-edited Update #6.
  if exists (
    select 1 from public.bf_announcements where update_number = 6
  ) then
    return;
  end if;

  select max(update_number) into highest_number
  from public.bf_announcements
  where update_number is not null;

  if highest_number is distinct from 5 then
    raise exception 'Expected Update #5 to be the latest numbered site update; found %', highest_number;
  end if;

  select last_value, is_called into sequence_value, sequence_called
  from public.bf_announcement_update_number_seq;

  if not sequence_called or sequence_value < highest_number then
    perform setval('public.bf_announcement_update_number_seq', highest_number, true);
  end if;

  insert into public.bf_announcements
    (id, author_id, author_name, title, body, image_path, update_number)
  values
    (
      gen_random_uuid(),
      null,
      'Beast Fusion Team',
      'New quests, card finishes & game improvements',
      $body$Update #6 brings new goals, collection options, and improvements across the game.

QUESTS & COMMUNITY
• The Home page now has daily, weekly, and lifelong goals. Three new daily goals are chosen each day; each completed daily goal gives 1,000 coins and 500 account XP.
• One weekly goal is chosen at a time. Completing it gives a Mythic+ Crate, 10,000 coins, 2,000 account XP, and 3 Fusion Cells.
• Lifelong goals keep progressing through repeat milestones. Each milestone gives coins, account XP, a random crate, and a Fusion Cell; every fifth milestone also gives a random variant you do not own, or a Variant Token if no eligible variant remains.
• Added lifelong goals for every card rarity, Bible reading time, and devotional reading.
• A weekly community goal gathers progress from everyone. Once complete, all players receive the exclusive reward selected by the admins.
• The Home page now shows public game rooms that are ready for players to join.

CARDS & COLLECTION
• Golden and Monochrome card copies can appear as rare card-pull finishes. They change the card’s look, not its rarity or Power. Their special frame borders have been removed for now; the finish effects and labels remain.
• Golden and Monochrome cards, along with animated variants, cannot be used as Fusion ingredients. Golden cards and Golden Fusions can be bred for coin rewards without consuming the card copy.
• Search and filter variants by name, recency, and animation in both Collection and Bestiary. Uncollected variants appear in gray, and variant rewards show the complete gameplay card.
• Card artwork no longer leaves empty blocks when an image is missing or still loading.

FUSION LAB & CARE DEN
• Fusion artwork prompts now ask for one combined creature instead of several animals in one scene, and can use ingredient-card artwork as a visual guide. Variants cannot be fused, and successful Cloudflare artwork is no longer sent back to artwork recovery.
• Pet Pills can be used in multiples. Pets can build up several level-ups, then claim them one at a time or all together; pet levels and XP have no hard cap.
• Higher pet levels unlock longer exploration trips, reaching 60–120 minutes at level 40 and 120–180 minutes at level 50, with further exploration unlocks through level 100.
• Mythic breeding costs 500 food and gives 1–4 duplicate copies. Golden breeding gives coins based on the food used and keeps the Golden card so it can be bred again.

MINIGAMES & BATTLES
• Animal Art Quiz and Bible Trivia questions now allow 15 seconds. Variants are excluded from the Animal Art Quiz.
• Minigame weekly standings now have separate boards and prizes for each difficulty.
• Connect Four bots use more varied moves, and Hard Connect Four and Chess bots are less difficult. Connect Four losses stay on the board so players can review the game and play again there.
• Blackjack results now show the total where you stood or busted. Two-player YouKnow games correctly treat second place as a loss.
• Gladiator Pit bets are capped at 1,000 coins. Losses settle automatically; winning bets give 250 account XP and losses give 100. Inbox results show the animals, artwork, winner, and loser.
• Battle Arena decks can include up to four triple-element Mythic Fusions.

TRADING MARKET, SHOP & REWARDS
• The Trading Market shows cards as they appear in Collection, lists 10 cards or trophies per page, and lets sellers add a note to an offer.
• Offers can include Pet Pills, Coin Shields, Fusion Cells, and custom-card vouchers. Completed trades arrive in the Inbox for players to claim. The card offer list now shows how many copies you own and how many you can trade.
• Crate batches show a loading bar while rewards are being prepared. In a multi-crate reveal, Next crate immediately shows the next crate’s rewards.
• Admins can send players items from the shop, including paid-shop offers, when a purchase needs to be restored.
• Birthday Inbox gifts now include an exclusive birthday hat, cake sticker, confetti card border, and 10,000 coins.
• Shop coin activity is available as a tab in Match Log. Updated art is used for the Mythic Fusion, Daily Spinner, Supporter Pack, and Fusion Cells.

Thank you for helping us improve Beast Fusion.$body$,
      null,
      nextval('public.bf_announcement_update_number_seq')::integer
    )
  returning update_number into assigned_number;

  if assigned_number <> 6 then
    raise exception 'Expected to publish Update #6, but received Update #%', assigned_number;
  end if;
end
$release$;

notify pgrst, 'reload schema';
commit;
