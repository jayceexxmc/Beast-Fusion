# Beast Fusion Android feature map

This is an inventory of the current player-facing routes in `artifacts/beast-fusion/src/App.tsx`.
It records intended offline coverage and online-only features that must not be removed
until the owner approves how Android should handle them.

## Planned local game sections

| Current section | Offline direction | Status |
| --- | --- | --- |
| Home, profile, avatar styles, levels, settings | Device-local profile and preferences; import existing profile once | Basic home/profile summary; local editing and settings not built |
| Collection, card showcase, Bestiary, grading, cosmetics | Import owned cards and appearance data; keep card views and collection editing local | Read-only collection and enlarged card view; showcase, Bestiary, grading actions, and cosmetics editing not built |
| Fusion, decks, Complex decks | Recreate using the imported collection and local saves | Not built |
| Battle, simple mode, results, history | Local matches and rewards, saved on device | Not built |
| Complex Mode and Complex Roguelite | Preserve the solo rules and make progress local | Not built |
| Minigames: Beastdoku, Peggle, Animal Quiz, Bible Trivia, Word Rush, Chess, Checkers, Blackjack, YouKnow, Connect Four, Trophy Wars, Gladiator Pit | Local game sessions and device-local records | Not built |
| Care Den, Care pets, Decathlon | Import pets and care resources, then replace server writes with local progression | Read-only transferred pet list; feeding, training, and Decathlon not built |
| Room and Solo Raids | Local templates and simulated participants; the latest HP rebalance is reflected in the Android rules | HP rules and template preview added; raid gameplay not built |
| Bible reading and devotionals | Local progress; confirm which licensed text/content can be bundled | Not built |
| Wiki and odds | Bundle current reference content with the app | Not built |

## Online-only behavior needing approval

These sections currently depend on other players, live services, or purchases.
No feature has been removed from the website or Android scope by this inventory.

| Current section | Proposed Android behavior |
| --- | --- |
| Online multiplayer and public rooms | Replace with local bot opponents, consistent with the offline-only decision |
| Friends, public player profiles, and social sharing | Remove from Android, or retain only read-only snapshots from transfer |
| Trading Market | Remove from Android; trades require other live accounts |
| Global leaderboards | Use simulated competitors and local standings; the owner previously approved this for Android |
| Inbox, weekly prizes, and public announcements | No live delivery offline; retain imported history only or omit |
| Paid Store and purchases | Keep existing owned items after transfer; decide whether new purchases remain web-only until cutover |
| Feedback and admin tools | Keep web-only; these are not player gameplay |

## Built foundations

- Expo mobile source project with native navigation and dark Beast Fusion styling.
- One-time email/password sign-in that transfers supported player records and owned artwork; credentials and Supabase sessions are not persisted.
- Versioned device-local save with resumable transfer staging.
- Local ZIP backup/restore for save data and artwork, with replacement confirmation and archive size/path checks.
- Read-only home, collection, card detail, and Care Den views; Android/iOS JavaScript exports compile.

## Transfer boundary

The selected setup is one in-app sign-in and one-time transfer. Credentials and auth
tokens must not be saved. After transfer, gameplay data, progress, settings, and needed
artwork must be read from device storage without recurring network requests.

The current web product and backend remain available until offline behavior is tested
and the owner separately approves a cutover. This document does not authorize shutdown.
