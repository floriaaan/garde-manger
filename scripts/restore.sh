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
  echo "drop database if exists \"${database}_restoring_$stamp\"" | sql
  fail "$1; the app still runs on its current data"
}

echo "Database, next to the current one..."
echo "create database \"${database}_restoring_$stamp\"" | sql
compose exec -T db sh -c 'pg_restore --exit-on-error --no-owner -U "$POSTGRES_USER" -d "'"${database}_restoring_$stamp"'"' \
  < "$backup/database.dump" || abandon "the dump does not load"

echo "Photos, next to the current ones..."
compose run --rm --no-deps -T --entrypoint sh backend -c \
  "mkdir /app/data/restoring-$stamp && tar -C /app/data/restoring-$stamp -xzf -" < "$backup/storage.tar.gz" \
  || abandon "the photos do not extract"

echo "Switching..."
compose stop backend
sql <<SQL
select count(pg_terminate_backend(pid)) > 0 from pg_stat_activity where datname = '$database' \g /dev/null
begin;
alter database "$database" rename to "${database}_before_$stamp";
alter database "${database}_restoring_$stamp" rename to "$database";
commit;
SQL
compose run --rm --no-deps -T --entrypoint sh backend -c \
  "cd /app/data && { [ ! -d storage ] || mv storage storage-before-$stamp; } && mv restoring-$stamp/storage storage && rmdir restoring-$stamp"
compose up -d backend

cat <<DONE
Restored. The previous data is kept until you remove it:
  database  ${database}_before_$stamp
  photos    /app/data/storage-before-$stamp (volume "storage")
DONE
[ ! -f "$backup/waitlist.sqlite3" ] || echo "The waitlist copy ($backup/waitlist.sqlite3) is left for you to put back by hand."
