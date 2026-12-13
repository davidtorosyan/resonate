#!/usr/bin/env bash
# Applies this repo's supabase/migrations/*.sql that the database hasn't seen, in order, each in
# its own transaction, and records each in Supabase's migration history.
#
# Shared project: Passport, Resonate and Groove all migrate the one Supabase project (Ensemble),
# so each records its migrations as "<repo>:<version>" — e.g. "passport:20261213000001" — and
# only ever looks at its own. (The Supabase CLI's `db push` refuses a history holding versions
# it has no file for, which is why this is plain psql.) Keep this script the same in every repo.
#
# Usage: apply-migrations.sh "$DATABASE_URL" <repo>
set -euo pipefail
url="$1"
repo="$2"
[[ "$repo" =~ ^[a-z][a-z0-9-]*$ ]] || { echo "bad repo name: $repo" >&2; exit 1; }
cd "$(dirname "$0")/migrations"

psql "$url" -v ON_ERROR_STOP=1 -q <<'SQL'
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
    version text primary key, statements text[], name text);
SQL

for file in *.sql; do
  version="$repo:${file%%_*}"
  name="${file#*_}"; name="${name%.sql}"
  seen=$(psql "$url" -At -v v="$version" <<'SQL'
select 1 from supabase_migrations.schema_migrations where version = :'v';
SQL
)
  if [ -n "$seen" ]; then
    echo "already applied: $file"
    continue
  fi
  echo "applying: $file"
  {
    echo "begin;"
    cat "$file"
    echo
    echo "insert into supabase_migrations.schema_migrations (version, name) values (:'v', :'n');"
    echo "commit;"
  } | psql "$url" -v ON_ERROR_STOP=1 -q -v v="$version" -v n="$name"
done
