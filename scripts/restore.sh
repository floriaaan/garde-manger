#!/bin/sh
# Puts a backup made by scripts/backup.sh back in place. Run it from the folder
# that holds compose.yml:
#
#   scripts/restore.sh backups/garde-manger-20260101-030000
#
# Nothing is deleted: the current database and photos are renamed, and the last
# lines say how. Use the app version that made the backup, or a newer one.
set -eu

backup=${1:?Usage: scripts/restore.sh <backup folder>}
stamp=$(date +%Y%m%d%H%M%S)

compose() { docker compose --profile '*' "$@"; }
fail() { echo "Restore failed: $1" >&2; exit 1; }
sql() { compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -qtA -U "$POSTGRES_USER" -d postgres'; }

[ -f "$backup/database.dump" ] && [ -f "$backup/storage.tar.gz" ] || fail "$backup is not a complete backup"
gzip -t "$backup/storage.tar.gz" || fail "the photo archive is unreadable"

if [ "${RESTORE_YES:-}" != 1 ]; then
  printf 'The app stops, then runs with the data from %s. Type "restore" to go on: ' "$backup"
  read -r answer
  [ "$answer" = restore ] || fail "cancelled, nothing changed"
fi

database=$(compose exec -T db printenv POSTGRES_DB)
abandon() {
  trap - INT TERM
  echo "drop database if exists \"${database}_restoring_$stamp\" with (force)" | sql || true
  compose run --rm --no-deps -T --entrypoint rm backend -rf "/app/data/restoring-$stamp" || true
  fail "$1; the app still runs on its current data"
}

# Interrupted while loading: the app never stopped, only the copy is unfinished.
trap 'abandon "interrupted"' INT TERM
echo "Database, next to the current one..."
echo "create database \"${database}_restoring_$stamp\"" | sql
compose exec -T db sh -c 'pg_restore --exit-on-error --no-owner -U "$POSTGRES_USER" -d "'"${database}_restoring_$stamp"'"' \
  < "$backup/database.dump" || abandon "the dump does not load"

echo "Photos, next to the current ones..."
compose run --rm --no-deps -T --entrypoint sh backend -c \
  "mkdir /app/data/restoring-$stamp && tar -C /app/data/restoring-$stamp -xzf -" < "$backup/storage.tar.gz" \
  || abandon "the photos do not extract"

# swap_databases <new> <name for the current one>: both change together, or neither.
swap_databases() {
  sql <<SQL
select count(pg_terminate_backend(pid)) > 0 from pg_stat_activity where datname in ('$database', '$1') \g /dev/null
begin;
alter database "$database" rename to "$2";
alter database "$1" rename to "$database";
commit;
SQL
}
in_data() { compose run --rm --no-deps -T --entrypoint sh backend -c "cd /app/data && $1"; }

# From here the app is stopped: whatever happens, it must run again on data that go together.
# What was done is read from the names themselves: an interruption can come between a step
# and any note of it.
undo() {
  trap - EXIT
  trap '' INT TERM
  echo "The switch failed, going back to the previous data..." >&2
  back=1
  in_data "if [ -d storage-before-$stamp ]; then mkdir -p restoring-$stamp && { [ ! -d storage ] || mv storage restoring-$stamp/storage; } && mv storage-before-$stamp storage; fi" || back=
  switched=$(echo "select count(*) from pg_database where datname = '${database}_before_$stamp'" | sql) || back=
  if [ "$switched" = 1 ]; then
    swap_databases "${database}_before_$stamp" "${database}_restoring_$stamp" || back=
  fi
  [ -n "$back" ] || fail "and the previous data could not be put back. The app is stopped. The database is ${database} or ${database}_before_$stamp, the photos are in storage or storage-before-$stamp (volume \"storage\")"
  compose up -d backend || fail "the previous data is back, but the app did not start"
  fail "the app runs again on its previous data. The copy being restored is left in ${database}_restoring_$stamp and /app/data/restoring-$stamp"
}

echo "Switching..."
trap undo EXIT
trap 'exit 130' INT TERM
compose stop backend
# Another client may reconnect between the two steps: worth a second try.
swap_databases "${database}_restoring_$stamp" "${database}_before_$stamp" ||
  { sleep 2; swap_databases "${database}_restoring_$stamp" "${database}_before_$stamp"; }
in_data "{ [ ! -d storage ] || mv storage storage-before-$stamp; } && mv restoring-$stamp/storage storage && { rmdir restoring-$stamp || true; }"
trap - EXIT INT TERM
compose up -d backend || echo "The data is restored, but the app did not start: see docker compose logs backend" >&2

cat <<DONE
Restored. The previous data is kept until you remove it:
  database  ${database}_before_$stamp
  photos    /app/data/storage-before-$stamp (volume "storage")
DONE
[ ! -f "$backup/waitlist.sqlite3" ] || echo "The waitlist copy ($backup/waitlist.sqlite3) is left for you to put back by hand."
