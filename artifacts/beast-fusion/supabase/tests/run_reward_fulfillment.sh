#!/usr/bin/env bash
# Entirely disposable PostgreSQL. No connection to the live Supabase project.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d /tmp/beast-fulfillment.XXXXXX)"
cleanup() { pg_ctl -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT
initdb -D "$TMP/data" -U "$(id -un)" --auth=trust --no-locale >"$TMP/init.log" 2>&1
pg_ctl -D "$TMP/data" -l "$TMP/server.log" -o "-h '' -k '$TMP' -p 55447" -w start >/dev/null
createdb -h "$TMP" -p 55447 -U "$(id -un)" beast_fusion_test
ARGS=(-X -h "$TMP" -p 55447 -U "$(id -un)" -d beast_fusion_test -v ON_ERROR_STOP=1)
psql "${ARGS[@]}" -q -f "$ROOT/tests/local_bootstrap.sql" >"$TMP/install.log" 2>&1
for file in "$ROOT"/migrations/*.sql; do
  prefix="$(basename "$file" | cut -d_ -f1)"
  if [[ "$prefix" == "138" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/local_minigame_art_fixture.sql" >>"$TMP/install.log" 2>&1
  fi
  if [[ "$prefix" == "194" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/local_eastern_raid_fixture.sql" >>"$TMP/install.log" 2>&1
  fi
  if [[ "$prefix" == "207" ]]; then
    # The welcome-mail migration expects the game's initial admin owner.
    psql "${ARGS[@]}" -q <<'SQL' >>"$TMP/install.log" 2>&1
insert into auth.users(id,email,raw_user_meta_data)
values('10e10000-0000-0000-0000-000000000001','pit-owner@game.test','{"username":"Joel Crespo"}')
on conflict(id) do nothing;
select set_config('request.jwt.claim.sub','10e10000-0000-0000-0000-000000000001',false);
select public.initialize_profile();
update public.profiles
set username='Joel Crespo'
where id='10e10000-0000-0000-0000-000000000001';
SQL
  fi
  if [[ "$prefix" == "265" ]]; then
    # The stipend migration edits the current numbered release entry.
    psql "${ARGS[@]}" -q <<'SQL' >>"$TMP/install.log" 2>&1
update public.bf_announcements
set update_number=5, body='Regular hourly and daily claims now award 100 coins each.'
where title='Connect Four difficulty modes';
SQL
  fi
  if ! psql "${ARGS[@]}" -q -f "$file" >>"$TMP/install.log" 2>&1; then tail -70 "$TMP/install.log"; exit 1; fi
  if [[ "$prefix" == "010" ]]; then
    psql "${ARGS[@]}" -q -v animals="$(node "$ROOT/../scripts/seed-catalog.mjs" --curated --json)" <<'SQL' >/dev/null
select public.bf_seed_animal_catalog(:'animals'::jsonb);
SQL
  fi
done
if [[ $# -gt 0 ]]; then
  for test in "$@"; do psql "${ARGS[@]}" -q -v allow_rollback_test=on -f "$ROOT/tests/$test"; done
else
  psql "${ARGS[@]}" -q -f "$ROOT/tests/reward_fulfillment.sql"
  psql "${ARGS[@]}" -q -f "$ROOT/tests/room_raids.sql"
  psql "${ARGS[@]}" -q -f "$ROOT/tests/care_xp_levels.sql"
  psql "${ARGS[@]}" -q -v allow_rollback_test=on -f "$ROOT/tests/fusion_artwork_recovery.sql"
fi
echo 'PASS disposable database regression tests.'
