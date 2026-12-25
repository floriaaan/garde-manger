#!/bin/sh
# Saves everything a household would miss: database, photos and, when it runs, the
# landing waitlist. Run it from the folder that holds compose.yml:
#
#   scripts/backup.sh [folder]        # default: ./backups
#
# BACKUP_KEEP=14 is how many backups stay in the folder; 0 keeps them all.
# Not included, on purpose: .env. Without its ENCRYPTION_KEY the saved Home
# Assistant tokens are unreadable, so keep a copy of it somewhere else.
set -eu
umask 077

folder=${1:-./backups}
keep=${BACKUP_KEEP:-14}
name=garde-manger-$(date +%Y%m%d-%H%M%S)
partial=$folder/.$name.partial

compose() { docker compose --profile '*' "$@"; }
fail() { echo "Backup failed: $1" >&2; exit 1; }

mkdir -p "$partial"
trap 'rm -rf "$partial"' EXIT
# Some shells skip the line above when interrupted, unless told to exit.
trap 'exit 130' INT TERM

echo "Database..."
compose exec -T db sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$partial/database.dump" \
  || fail "the database could not be read"
# A dump cut short still looks like a file: only one that Postgres can list counts.
compose exec -T db pg_restore --list < "$partial/database.dump" > /dev/null \
  || fail "the database dump is unreadable"

echo "Photos..."
compose run --rm --no-deps -T --entrypoint tar backend -C /app/data -czf - storage > "$partial/storage.tar.gz" \
  || fail "the photos could not be read"
gzip -t "$partial/storage.tar.gz" || fail "the photo archive is unreadable"

waitlist_error=
if compose ps --services --status running | grep -qx landing; then
  echo "Waitlist..."
  # The file only exists once someone has signed up: no output means nobody has.
  compose exec -T landing node -e '
    const { DatabaseSync } = require("node:sqlite")
    const { existsSync, readFileSync, rmSync } = require("node:fs")
    const file = process.env.WAITLIST_DB_PATH ?? "./data/waitlist.sqlite3"
    if (!existsSync(file)) process.exit(0)
    const copy = "/tmp/waitlist-backup.sqlite3"
    rmSync(copy, { force: true })
    new DatabaseSync(file, { readOnly: true }).exec(`VACUUM INTO \u0027${copy}\u0027`)
    process.stdout.write(readFileSync(copy), () => rmSync(copy))
  ' > "$partial/waitlist.sqlite3" || waitlist_error=1
  # A waitlist that cannot be read must not cost the database and the photos.
  if [ -n "$waitlist_error" ] || [ ! -s "$partial/waitlist.sqlite3" ]; then rm -f "$partial/waitlist.sqlite3"; fi
fi

mv "$partial" "$folder/$name"
echo "Saved in $folder/$name ($(du -sh "$folder/$name" | cut -f1))"

if [ "$keep" -gt 0 ]; then
  # The slash follows a folder that is a link to another disk.
  find "$folder/" -maxdepth 1 -type d -name 'garde-manger-????????-??????' | sort -r | tail -n "+$((keep + 1))" |
    while read -r old; do
      rm -rf "$old"
      echo "Removed the older $old"
    done
fi

[ -z "$waitlist_error" ] || fail "the waitlist could not be read; the database and the photos are saved"
