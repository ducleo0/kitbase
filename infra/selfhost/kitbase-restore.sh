#!/usr/bin/env bash
# Kitbase restore steps that touch Postgres (ADR-023 §7). Runs in a one-off
# container of the pinned postgres image, started by `./kitbase restore`,
# connected as the migration login (superuser `postgres`): restore never uses
# kitbase_backup (ADR-023 §6). The host script stops and starts the services
# and runs `migrate`; this script only checks files and handles databases:
#
#   check <file.dump>        steps 1-2: .json, SHA-256, pg_restore --list, versions
#   state                    is there Kitbase data in `kitbase`? (counts only)
#   create <db>              empty database for the restore or the drill
#   load <db> <file.dump>    pg_restore in one transaction, stop at the first error
#   revoke <db>              step 8: sign everybody out, drop unused login codes
#   summary <db>             counts for the drill report
#   swap <db> <old name>     step 9: kitbase -> <old name>, <db> -> kitbase
#   clone                    step 5 of upgrade: kitbase -> kitbase_pre_upgrade
#   revert <failed name>     roll back upgrade: kitbase -> <failed name>,
#                            kitbase_pre_upgrade -> kitbase; older failed copies removed
#   drop <db>                remove a restore, drill, pre_upgrade or failed database
#   record <kind> <outcome> <code> <started> <details-json>   one platform.ops_run row
#
# Output carries file names, versions, counts and fixed codes only: never a
# record value, a name, an e-mail address or a secret (ADR-023 §8, C14-S02 AC8).
set -euo pipefail
umask 077

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

stop() {
  printf 'restore: %s: %s\n' "$1" "$2" >&2
  exit 1
}

# psql/pg_restore name objects in their messages, never row values; DETAIL,
# HINT, CONTEXT and "Command was" lines (which may quote a value) are dropped.
first_error() {
  grep -v -i -E '(detail|hint|context):|command was:' "$1" | grep -i -m 1 -E 'error|fatal|could not' |
    sed -e 's/^[a-z_]*: error: //' -e 's/^[a-z_]*: //' | cut -c 1-300 || true
}

sql() { psql -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }

json_field() {
  sed -n "s/^[[:space:]]*\"$1\":[[:space:]]*\"\{0,1\}\([^\",]*\)\"\{0,1\},\{0,1\}[[:space:]]*\$/\1/p" "$2" | head -n 1
}

vn_time() { date -u -d "@$(($1 + 7 * 3600))" '+%d/%m/%Y %H:%M'; }

semver='^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'

# SemVer precedence of two release versions: prints -1, 0 or 1.
compare_versions() {
  local a_core="${1%%-*}" b_core="${2%%-*}" a_pre="" b_pre="" i x y
  [[ "$1" == *-* ]] && a_pre="${1#*-}"
  [[ "$2" == *-* ]] && b_pre="${2#*-}"
  IFS=. read -r -a a <<<"$a_core"
  IFS=. read -r -a b <<<"$b_core"
  for i in 0 1 2; do
    x="${a[$i]:-0}" y="${b[$i]:-0}"
    if ((10#$x != 10#$y)); then
      ((10#$x < 10#$y)) && echo -1 || echo 1
      return
    fi
  done
  if [[ "$a_pre" == "$b_pre" ]]; then echo 0; elif [[ -z "$a_pre" ]]; then echo 1; elif [[ -z "$b_pre" ]]; then echo -1; elif [[ "$a_pre" < "$b_pre" ]]; then echo -1; else echo 1; fi
}

# Only restore, drill, upgrade copy and failed-upgrade databases are ever
# created, dropped or renamed here (ADR-023 §2, §7).
scratch_name() {
  [[ "$1" =~ ^kitbase_(restore|drill_[0-9]{8}_[0-9]{6}|pre_upgrade|failed_[0-9]{8}_[0-9]{6})$ ]] ||
    stop restore.usage "not a restore database name: $1"
}

cmd_check() {
  [[ $# -eq 1 ]] || stop restore.usage "usage: check <file.dump>"
  local dump="$1" name meta
  name="$(basename "$dump")"
  meta="${dump%.dump}.json"
  [[ "$dump" == *.dump ]] || stop restore.not_kitbase "$name is not a Kitbase backup (a Kitbase backup ends in .dump and has a .json next to it)"
  [[ -f "$dump" ]] || stop restore.not_found "$name: file not found"
  [[ -f "$meta" ]] || stop restore.not_kitbase "$name: $(basename "$meta") is missing next to it, so this is not a Kitbase backup (copy the .json together with the .dump)"

  local format file kind created data_version kitbase_version sha size
  format="$(json_field format "$meta")"
  file="$(json_field file "$meta")"
  kind="$(json_field kind "$meta")"
  created="$(json_field created_at "$meta")"
  kitbase_version="$(json_field kitbase_version "$meta")"
  data_version="$(json_field data_version "$meta")"
  [[ "$data_version" == null ]] && data_version=""
  data_version="${data_version:-$kitbase_version}"
  sha="$(json_field sha256 "$meta")"
  size="$(json_field size "$meta")"
  if [[ "$format" != 1 || "$file" != "$name" || ! "$kind" =~ ^(scheduled|manual|pre-upgrade|pre-restore)$ ||
    ! "$created" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ || ! "$data_version" =~ $semver ||
    ! "$sha" =~ ^[0-9a-f]{64}$ || ! "$size" =~ ^[0-9]+$ ]]; then
    stop restore.not_kitbase "$name: $(basename "$meta") is not the description of a Kitbase backup"
  fi

  local actual
  actual="$(stat -c %s "$dump")"
  ((actual == size)) || stop restore.checksum "$name: size $actual bytes, expected $size (truncated or changed); use another backup"
  [[ "$(sha256sum "$dump" | cut -d ' ' -f 1)" == "$sha" ]] ||
    stop restore.checksum "$name: SHA-256 does not match (the file was changed); use another backup"
  pg_restore --list "$dump" >"$WORK/toc" 2>"$WORK/list.err" ||
    stop restore.not_kitbase "$name: pg_restore cannot read it ($(first_error "$WORK/list.err"))"
  grep -q ' TABLE platform kysely_migration ' "$WORK/toc" ||
    stop restore.not_kitbase "$name: this dump does not hold a Kitbase database"

  local installed="${KITBASE_VERSION:-}" minimum="${KITBASE_RESTORE_MIN:-}"
  [[ "$installed" =~ $semver ]] || stop restore.usage "KITBASE_VERSION is not set"
  if [[ "$(compare_versions "$data_version" "$installed")" == 1 ]]; then
    stop restore.backup_newer "$name holds data of Kitbase $data_version, newer than the installed Kitbase $installed: install Kitbase $data_version (or newer) first, then restore"
  fi
  if [[ -n "$minimum" && "$(compare_versions "$data_version" "$minimum")" == -1 ]]; then
    stop restore.backup_too_old "$name holds data of Kitbase $data_version; Kitbase $installed restores backups of Kitbase $minimum or newer: install Kitbase $data_version, restore there, then upgrade step by step"
  fi

  printf 'file=%s\ncreated_at=%s\ncreated_vn=%s\ndata_version=%s\nkind=%s\nsize=%s\n' \
    "$name" "$created" "$(vn_time "$(date -u -d "$created" +%s)")" "$data_version" "$kind" "$size"
}

cmd_state() {
  local exists has workspaces=0
  exists="$(sql -d postgres -c "select count(*) from pg_database where datname = 'kitbase'" 2>"$WORK/state.err")" ||
    stop restore.db_unreachable "cannot connect to the database server ($(first_error "$WORK/state.err"))"
  if [[ "$exists" != 1 ]]; then
    printf 'live=missing\nworkspaces=0\n'
    return
  fi
  has="$(sql -d kitbase -c "select to_regclass('platform.kysely_migration') is not null" 2>"$WORK/state.err")" ||
    stop restore.db_unreachable "cannot read the current database ($(first_error "$WORK/state.err"))"
  if [[ "$has" != t ]]; then
    printf 'live=empty\nworkspaces=0\n'
    return
  fi
  if [[ "$(sql -d kitbase -c "select to_regclass('identity.workspace') is not null")" == t ]]; then
    workspaces="$(sql -d kitbase -c 'select count(*) from identity.workspace')"
  fi
  printf 'live=kitbase\nworkspaces=%s\n' "$workspaces"
}

cmd_create() {
  scratch_name "$1"
  sql -d postgres -v db="$1" >/dev/null 2>"$WORK/create.err" <<'SQL' ||
select format('drop database if exists %I with (force)', :'db') \gexec
select format('create database %I', :'db') \gexec
SQL
    stop restore.failed "cannot create database $1 ($(first_error "$WORK/create.err"))"
}

cmd_drop() {
  if [[ ! "${1:-}" =~ ^kitbase_before_restore_[0-9]{8}_[0-9]{6}$ ]]; then
    scratch_name "${1:-}"
  fi
  sql -d postgres -v db="$1" >/dev/null 2>"$WORK/drop.err" <<'SQL' ||
select format('drop database if exists %I with (force)', :'db') \gexec
SQL
    stop restore.failed "cannot remove database $1 ($(first_error "$WORK/drop.err"))"
}

cmd_load() {
  scratch_name "$1"
  pg_restore --no-password --single-transaction --exit-on-error -d "$1" "$2" 2>"$WORK/load.err" ||
    stop restore.failed "pg_restore stopped, nothing was loaded ($(first_error "$WORK/load.err"))"
}

cmd_revoke() {
  scratch_name "$1"
  local counts
  counts="$(sql -d "$1" 2>"$WORK/revoke.err" <<'SQL'
begin;
with s as (delete from auth.session returning 1), v as (delete from auth.verification returning 1)
select (select count(*) from s) || ' ' || (select count(*) from v);
commit;
SQL
  )" || stop restore.failed "cannot sign out the sessions of the restored copy ($(first_error "$WORK/revoke.err"))"
  read -r sessions codes <<<"$counts"
  printf 'sessions=%s\nlogin_codes=%s\n' "$sessions" "$codes"
}

cmd_summary() {
  scratch_name "$1"
  sql -d "$1" -F ' ' 2>"$WORK/summary.err" <<'SQL' ||
select 'workspaces=' || (select count(*) from identity.workspace),
  'tables=' || (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg_toast%'),
  'migrations=' || (select count(*) from platform.kysely_migration);
SQL
    stop restore.failed "cannot read the restored copy ($(first_error "$WORK/summary.err"))"
}

# Step 9: both renames in one transaction, so `kitbase` always exists. The
# services are stopped; leftover connections (a `./kitbase jobs` run, psql)
# are closed first. A copy kept from an earlier restore is removed, and so is
# the old database when it held no Kitbase data (a fresh server).
cmd_swap() {
  scratch_name "$1"
  local old="$2" attempt
  [[ "$old" =~ ^kitbase_before_restore_[0-9]{8}_[0-9]{6}$ ]] || stop restore.usage "bad name: $old"
  for attempt in 1 2 3; do
    if sql -d postgres -v db="$1" -v old="$old" >/dev/null 2>"$WORK/swap.err" <<'SQL'; then
select count(pg_terminate_backend(pid)) from pg_stat_activity
  where datname in ('kitbase', :'db') and pid <> pg_backend_pid();
begin;
select format('alter database kitbase rename to %I', :'old') \gexec
select format('alter database %I rename to kitbase', :'db') \gexec
commit;
SQL
      break
    fi
    ((attempt < 3)) || stop restore.failed "cannot switch to the restored copy, the current data is unchanged ($(first_error "$WORK/swap.err"))"
    sleep 2
  done
  local stale
  stale="$(sql -d postgres -v old="$old" <<'SQL'
select datname from pg_database where datname like 'kitbase\_before\_restore\_%' and datname <> :'old' order by 1;
SQL
  )"
  if [[ "$(sql -d "$old" -c "select to_regclass('platform.kysely_migration') is null")" == t ]]; then
    stale="$stale"$'\n'"$old"
  fi
  local db
  for db in $stale; do
    [[ "$db" =~ ^kitbase_before_restore_[0-9]{8}_[0-9]{6}$ ]] || continue
    sql -d postgres -v db="$db" >/dev/null 2>"$WORK/stale.err" <<'SQL' ||
select format('drop database if exists %I with (force)', :'db') \gexec
SQL
      printf 'restore: warning: could not remove %s (%s)\n' "$db" "$(first_error "$WORK/stale.err")" >&2
  done
  if [[ " $stale " == *"$old"* ]]; then printf 'kept=\n'; else printf 'kept=%s\n' "$old"; fi
}

# Step 5 of an upgrade (ADR-023 §2): keep a copy of the database as it was
# before the upgrade. Connections to both databases are closed first: CREATE
# DATABASE ... TEMPLATE needs the source and the target free.
cmd_clone() {
  local attempt
  for attempt in 1 2 3; do
    if sql -d postgres >/dev/null 2>"$WORK/clone.err" <<'SQL'; then
select count(pg_terminate_backend(pid)) from pg_stat_activity
  where datname in ('kitbase', 'kitbase_pre_upgrade') and pid <> pg_backend_pid();
select format('drop database if exists %I with (force)', 'kitbase_pre_upgrade') \gexec
select format('create database %I template kitbase', 'kitbase_pre_upgrade') \gexec
SQL
      return 0
    fi
    ((attempt < 3)) || stop restore.failed "cannot copy the database, the current data is unchanged ($(first_error "$WORK/clone.err"))"
    sleep 2
  done
}

# Automatic rollback of an upgrade (ADR-023 §2): both renames in one
# transaction, so `kitbase` always exists (the new data is kept as the failed
# copy for diagnosis). Older kitbase_failed_* copies are removed; one stays.
cmd_revert() {
  [[ $# -eq 1 ]] || stop restore.usage "usage: revert <kitbase_failed_YYYYMMDD_HHMMSS>"
  local failed="$1" attempt stale db
  [[ "$failed" =~ ^kitbase_failed_[0-9]{8}_[0-9]{6}$ ]] || stop restore.usage "bad name: $failed"
  for attempt in 1 2 3; do
    if sql -d postgres -v failed="$failed" >/dev/null 2>"$WORK/revert.err" <<'SQL'; then
select count(pg_terminate_backend(pid)) from pg_stat_activity
  where datname in ('kitbase', 'kitbase_pre_upgrade', :'failed') and pid <> pg_backend_pid();
begin;
select format('alter database kitbase rename to %I', :'failed') \gexec
select format('alter database %I rename to kitbase', 'kitbase_pre_upgrade') \gexec
commit;
SQL
      break
    fi
    ((attempt < 3)) || stop restore.failed "cannot go back to the data before the upgrade, the new database is unchanged ($(first_error "$WORK/revert.err"))"
    sleep 2
  done
  stale="$(sql -d postgres -v keep="$failed" 2>"$WORK/stale.err" <<'SQL'
select datname from pg_database where datname like 'kitbase\_failed\_%' and datname <> :'keep' order by 1;
SQL
  )" || stop restore.failed "cannot list the older failed databases ($(first_error "$WORK/stale.err"))"
  for db in $stale; do
    [[ "$db" =~ ^kitbase_failed_[0-9]{8}_[0-9]{6}$ ]] || continue
    sql -d postgres -v db="$db" >/dev/null 2>"$WORK/stale.err" <<'SQL' ||
select format('drop database if exists %I with (force)', :'db') \gexec
SQL
      printf 'restore: warning: could not remove %s (%s)\n' "$db" "$(first_error "$WORK/stale.err")" >&2
  done
  printf 'kept=%s\n' "$failed"
}

cmd_record() {
  local kind="$1" outcome="$2" code="$3" started="$4" details="$5"
  [[ "$(sql -d kitbase -c "select to_regclass('platform.ops_run') is not null" 2>/dev/null)" == t ]] || return 0
  sql -d kitbase -v kind="$kind" -v outcome="$outcome" -v code="$code" -v started="$started" \
    -v version="${KITBASE_VERSION:-}" -v build="${KITBASE_BUILD:-}" -v details="$details" >/dev/null 2>"$WORK/record.err" <<'SQL' ||
insert into platform.ops_run (kind, started_at, outcome, code, kitbase_version, build, details)
values (:'kind', :'started', :'outcome', nullif(:'code', ''), nullif(:'version', ''), nullif(:'build', ''), :'details'::jsonb);
SQL
    printf 'restore: warning: could not record this run in platform.ops_run (%s)\n' "$(first_error "$WORK/record.err")" >&2
}

command="${1:-}"
[[ $# -gt 0 ]] && shift
case "$command" in
  check) cmd_check "$@" ;;
  state) cmd_state ;;
  create) cmd_create "$@" ;;
  load) cmd_load "$@" ;;
  revoke) cmd_revoke "$@" ;;
  summary) cmd_summary "$@" ;;
  swap) cmd_swap "$@" ;;
  clone) cmd_clone "$@" ;;
  revert) cmd_revert "$@" ;;
  drop) cmd_drop "$@" ;;
  record) cmd_record "$@" ;;
  *) stop restore.usage "usage: check | state | create | load | revoke | summary | swap | clone | revert | drop | record" ;;
esac
