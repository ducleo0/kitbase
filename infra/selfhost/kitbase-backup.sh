#!/usr/bin/env bash
# Kitbase backup (ADR-023 §6). Runs inside the `backup` service (the pinned
# postgres image) as role kitbase_backup; started through ./kitbase:
#
#   serve                  long-running service (the schedule arrives in C14-S03)
#   backup <kind>          one full backup: scheduled | manual | pre-upgrade | pre-restore
#   verify <file.dump>     check a backup against its .json (SHA-256, size, pg_restore --list)
#
# Output and logs carry file names, sizes, versions and fixed codes only:
# never a record value, a name, an e-mail address or a secret (ADR-023 §8).
set -euo pipefail
umask 077

DIR=/backups
HOST_DIR="${KITBASE_BACKUP_HOST_DIR:-$DIR}"
FLOOR_KB=$((${KITBASE_BACKUP_FLOOR_MB:-1024} * 1024))
CHECK_SECONDS="${KITBASE_BACKUP_CHECK_SECONDS:-10}"
SAFE_MARGIN_KB=$((1024 * 1024))
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say() { printf '%s\n' "$*"; }
stop() {
  printf 'backup: %s: %s\n' "$1" "$2" >&2
  exit 1
}

# pg_dump/pg_restore/psql messages name objects, never row values; DETAIL and
# HINT lines (which may quote a value) are dropped.
first_error() {
  grep -v -i -E '(detail|hint|context):' "$1" | grep -i -m 1 -E 'error|fatal|could not' |
    sed -e 's/^[a-z_]*: error: //' -e 's/^[a-z_]*: //' | cut -c 1-300 || true
}

free_kb() { df -Pk "$DIR" | awk 'NR == 2 { print $4 }'; }
mb() { awk -v b="$1" 'BEGIN { printf "%.1f MB", b / 1048576 }'; }
vn_time() { date -u -d "@$(($1 + 7 * 3600))" '+%d/%m/%Y %H:%M'; }
json_field() {
  sed -n "s/^[[:space:]]*\"$1\":[[:space:]]*\"\{0,1\}\([^\",]*\)\"\{0,1\},\{0,1\}[[:space:]]*\$/\1/p" "$2" | head -n 1
}

# One ops_run row per run (ADR-023 §8); the backup itself stands even when the
# row cannot be written.
record() {
  local outcome="$1" code="$2" details="$3"
  psql -X -q -v ON_ERROR_STOP=1 -v started="$STARTED_ISO" -v outcome="$outcome" \
    -v code="$code" -v version="${KITBASE_VERSION:-}" -v build="${KITBASE_BUILD:-}" \
    -v details="$details" >/dev/null 2>"$WORK/record.err" <<'SQL' ||
insert into platform.ops_run (kind, started_at, outcome, code, kitbase_version, build, details)
values ('backup', :'started', :'outcome', nullif(:'code', ''), nullif(:'version', ''),
  nullif(:'build', ''), :'details'::jsonb);
SQL
    say "backup: warning: could not record this run in platform.ops_run ($(first_error "$WORK/record.err"))" >&2
}

fail_run() {
  local code="$1" message="$2"
  rm -f "$DIR"/*.partial
  if [[ -n "${DB_OK:-}" ]]; then
    record failed "$code" "{\"backup_kind\":\"$KIND\",\"free_bytes\":$(($(free_kb) * 1024))}"
  fi
  stop "$code" "$message"
}

latest_size() {
  local file size
  file="$(ls -1t "$DIR"/kitbase-*.json 2>/dev/null | head -n 1 || true)"
  [[ -n "$file" ]] || {
    echo 0
    return
  }
  size="$(json_field size "$file")"
  [[ "$size" =~ ^[0-9]+$ ]] && echo "$size" || echo 0
}

cmd_backup() {
  KIND="${1:-manual}"
  [[ "$KIND" =~ ^(scheduled|manual|pre-upgrade|pre-restore)$ ]] || stop backup.usage "unknown backup kind"
  [[ "${KITBASE_VERSION:-}" =~ ^[0-9A-Za-z.+-]+$ ]] || stop backup.usage "KITBASE_VERSION is not set"
  [[ -d "$DIR" && -w "$DIR" ]] || stop backup.dir_unwritable "cannot write to the backups folder $HOST_DIR"
  exec 9>"$DIR/.lock"
  flock -n 9 || stop ops.busy "another backup is running"
  local started
  started="$(date -u +%s)"
  STARTED_ISO="$(date -u -d "@$started" +%Y-%m-%dT%H:%M:%SZ)"
  # Left over by a run that was killed: never valid, we hold the lock.
  rm -f "$DIR"/*.partial

  if ! psql -X -A -t -q -c 'select 1' >/dev/null 2>"$WORK/connect.err"; then
    fail_run backup.db_unreachable "cannot connect to the database ($(first_error "$WORK/connect.err")). Is Kitbase running? See ./kitbase status"
  fi
  DB_OK=1

  local free safe
  free="$(free_kb)"
  if ((free < FLOOR_KB)); then
    fail_run backup.disk_low "only $(mb $((free * 1024))) free in $HOST_DIR, at least $(mb $((FLOOR_KB * 1024))) is needed; nothing was deleted"
  fi
  safe=$((2 * $(latest_size) / 1024 + SAFE_MARGIN_KB))
  if ((free < safe)); then
    say "backup: warning: $(mb $((free * 1024))) free in $HOST_DIR is below the safe level of $(mb $((safe * 1024))); trying anyway" >&2
  fi

  local meta last_migration data_version postgres_version
  meta="$(psql -X -A -t -q -F '|' -c "select
      coalesce((select name from platform.kysely_migration order by name desc limit 1), ''),
      coalesce((select kitbase_version from platform.ops_run where kind = 'migrate' and outcome = 'ok'
        order by finished_at desc limit 1), ''),
      current_setting('server_version')" 2>"$WORK/meta.err")" ||
    fail_run backup.dump_failed "cannot read the database version ($(first_error "$WORK/meta.err"))"
  IFS='|' read -r last_migration data_version postgres_version <<<"$meta"
  last_migration="$(tr -cd 'A-Za-z0-9_' <<<"$last_migration")"
  data_version="$(tr -cd 'A-Za-z0-9.+-' <<<"$data_version")"
  postgres_version="$(tr -cd 'A-Za-z0-9 ._()+-' <<<"$postgres_version")"

  local name base n=1
  base="kitbase-$(date -u -d "@$started" +%Y%m%dT%H%MZ)-v$KITBASE_VERSION-$KIND"
  name="$base"
  while [[ -e "$DIR/$name.dump" || -e "$DIR/$name.json" ]]; do
    n=$((n + 1))
    name="$base-$n"
  done
  local partial="$DIR/$name.dump.partial"

  # One snapshot for the whole dump: consistent, writes are not blocked.
  pg_dump -Fc --no-password -f "$partial" 2>"$WORK/dump.err" &
  local pid=$! low="" ticks=0 status=0
  while kill -0 "$pid" 2>/dev/null; do
    sleep 1
    ticks=$((ticks + 1))
    if ((ticks % CHECK_SECONDS == 0)) && (($(free_kb) < FLOOR_KB)); then
      low=1
      kill "$pid" 2>/dev/null || true
      break
    fi
  done
  wait "$pid" || status=$?
  if [[ -n "$low" ]]; then
    fail_run backup.disk_low "free space in $HOST_DIR fell below $(mb $((FLOOR_KB * 1024))) during the backup; stopped, nothing was deleted"
  fi
  if ((status != 0)); then
    fail_run backup.dump_failed "pg_dump failed ($(first_error "$WORK/dump.err"))"
  fi
  if ! pg_restore --list "$partial" >/dev/null 2>"$WORK/list.err"; then
    fail_run backup.verify_failed "the new backup cannot be read back ($(first_error "$WORK/list.err"))"
  fi

  local size sha finished
  size="$(stat -c %s "$partial")"
  sha="$(sha256sum "$partial" | cut -d ' ' -f 1)"
  finished="$(date -u +%s)"
  cat >"$DIR/$name.json.partial" <<JSON
{
  "format": 1,
  "file": "$name.dump",
  "kind": "$KIND",
  "created_at": "$STARTED_ISO",
  "kitbase_version": "$KITBASE_VERSION",
  "build": "$(tr -cd 'A-Za-z0-9' <<<"${KITBASE_BUILD:-}")",
  "data_version": $([[ -n "$data_version" ]] && printf '"%s"' "$data_version" || printf null),
  "last_migration": "$last_migration",
  "postgres_version": "$postgres_version",
  "size": $size,
  "sha256": "$sha"
}
JSON
  # The .dump appears first: a .dump without its .json never verifies.
  mv "$partial" "$DIR/$name.dump"
  mv "$DIR/$name.json.partial" "$DIR/$name.json"
  record ok "" "{\"backup_kind\":\"$KIND\",\"file\":\"$name.dump\",\"size\":$size,\"duration_ms\":$(((finished - started) * 1000)),\"free_bytes\":$(($(free_kb) * 1024))}"

  say "Backup created: $HOST_DIR/$name.dump"
  say "  Time:    $(vn_time "$started") (Vietnam time)"
  say "  Version: Kitbase $KITBASE_VERSION"
  say "  Size:    $(mb "$size") ($size bytes)"
  say "  Check:   ./kitbase backup verify $HOST_DIR/$name.dump"
}

cmd_verify() {
  [[ $# -eq 1 ]] || stop backup.usage "usage: verify <file.dump>"
  local dump="$1"
  [[ "$dump" == *.json ]] && dump="${dump%.json}.dump"
  local name meta
  name="$(basename "$dump")"
  meta="${dump%.dump}.json"
  [[ "$dump" == *.dump && -f "$dump" ]] || stop backup.verify_failed "$name: file not found"
  [[ -f "$meta" ]] || stop backup.verify_failed "$name: $(basename "$meta") is missing next to it"
  local expected_sha expected_size size sha
  expected_sha="$(json_field sha256 "$meta")"
  expected_size="$(json_field size "$meta")"
  [[ "$expected_sha" =~ ^[0-9a-f]{64}$ && "$expected_size" =~ ^[0-9]+$ ]] ||
    stop backup.verify_failed "$name: $(basename "$meta") is damaged"
  size="$(stat -c %s "$dump")"
  ((size == expected_size)) || stop backup.verify_failed "$name: size $size bytes, expected $expected_size (truncated or changed)"
  sha="$(sha256sum "$dump" | cut -d ' ' -f 1)"
  [[ "$sha" == "$expected_sha" ]] || stop backup.verify_failed "$name: SHA-256 does not match (the file was changed)"
  pg_restore --list "$dump" >/dev/null 2>"$WORK/list.err" ||
    stop backup.verify_failed "$name: pg_restore cannot read it ($(first_error "$WORK/list.err"))"
  local created
  created="$(json_field created_at "$meta")"
  say "Backup is valid: $name"
  say "  Time:    $(vn_time "$(date -u -d "$created" +%s)") (Vietnam time)"
  say "  Version: Kitbase $(json_field kitbase_version "$meta")"
  say "  Size:    $(mb "$size") ($size bytes)"
}

cmd_serve() {
  # C14-S03 adds the schedule here; until then the service only waits.
  trap 'exit 0' TERM INT
  while :; do
    sleep 3600 &
    wait $! || true
  done
}

command="${1:-}"
[[ $# -gt 0 ]] && shift
case "$command" in
  serve) cmd_serve ;;
  backup) cmd_backup "$@" ;;
  verify) cmd_verify "$@" ;;
  *) stop backup.usage "usage: serve | backup <kind> | verify <file.dump>" ;;
esac
