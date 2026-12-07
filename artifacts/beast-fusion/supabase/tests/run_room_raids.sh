#!/usr/bin/env bash
# Disposable PostgreSQL only. Never connects to the game's database.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d /tmp/beast-room-raids.XXXXXX)"
cleanup() { pg_ctl -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT
initdb -D "$TMP/data" -U "$(id -un)" --auth=trust --no-locale >"$TMP/init.log" 2>&1
pg_ctl -D "$TMP/data" -l "$TMP/server.log" -o "-h '' -k '$TMP' -p 55442" -w start >/dev/null
createdb -h "$TMP" -p 55442 -U "$(id -un)" beast_fusion_test
ARGS=(-X -h "$TMP" -p 55442 -U "$(id -un)" -d beast_fusion_test -v ON_ERROR_STOP=1)
psql "${ARGS[@]}" -q -f "$ROOT/tests/local_bootstrap.sql" >"$TMP/install.log" 2>&1
for file in "$ROOT"/migrations/*.sql; do
  prefix="$(basename "$file" | cut -d_ -f1)"
  if [[ "$prefix" == "138" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/local_minigame_art_fixture.sql" >>"$TMP/install.log" 2>&1
  fi
  if ! psql "${ARGS[@]}" -q -f "$file" >>"$TMP/install.log" 2>&1; then tail -80 "$TMP/install.log"; exit 1; fi
  if [[ "$prefix" == "010" ]]; then
    psql "${ARGS[@]}" -q -v animals="$(node "$ROOT/../scripts/seed-catalog.mjs" --curated --json)" <<'SQL' >/dev/null
select public.bf_seed_animal_catalog(:'animals'::jsonb);
SQL
  fi
done
psql "${ARGS[@]}" -q -f "$ROOT/tests/room_raids.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/minigame_art_only.sql" -f "$ROOT/tests/raid.sql" \
  -f "$ROOT/tests/care_xp_upgrade.sql" -f "$ROOT/tests/youknow_team_choice.sql"
