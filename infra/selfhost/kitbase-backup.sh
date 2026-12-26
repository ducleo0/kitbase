#!/usr/bin/env bash
# Kitbase backup (ADR-023 §6). Runs inside the `backup` service (the pinned
# postgres image) as role kitbase_backup; started through ./kitbase:
#
#   serve                  long-running service: scheduled backups (C14-S03)
#   backup <kind>          one full backup: scheduled | manual | pre-upgrade | pre-restore
#   verify <file.dump>     check a backup against its .json (SHA-256, size, pg_restore --list)
#   next-slot <epoch>      print the next scheduled time after <epoch> (used by tests)
#   missed-count <a> <b>   print how many scheduled times fall in (a, b] (used by tests)
#   missed-ref <last> <first> <restored>   print the time missed times count from (used by tests)
#
# Schedule (ADR-023 §6): KITBASE_BACKUP_HOURS, hours in Vietnam time (default
# 3, i.e. 20:00 UTC), and KITBASE_BACKUP_KEEP, scheduled backups kept (default
# 14). A time missed while the service was down is not run late: one
# backup.missed row records it and the next backup follows the schedule.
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
# ops_run rows that could not be written (database down): kept here and
# written once the database answers again, so a failure is never lost.
PENDING="$DIR/.ops_run-pending"
# Written by ./kitbase restore once the restored data is in place: when that
# restore started (epoch seconds, ADR-023 §7).
RESTORED="$DIR/.restored-at"
VN_OFFSET=$((7 * 3600))
DAY=86400
# A scheduled time reached this late (paused machine, a previous backup still
# running) counts as missed rather than run late.
GRACE_SECONDS="${KITBASE_BACKUP_GRACE_SECONDS:-600}"
# A scheduled backup waits this long for a backup started by hand.
LOCK_WAIT_SECONDS="${KITBASE_BACKUP_LOCK_WAIT_SECONDS:-1800}"
KIND=""
SLOT_ISO=""
STARTED_ISO="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
WORK="$(mktemp -d)"
trap on_exit EXIT

say() { printf '%s\n' "$*"; }
stop() {
  REPORTED=1
  printf 'backup: %s: %s\n' "$1" "$2" >&2
  exit 1
}

# Any other way out of a backup (an unexpected write error, for example the
# disk filling up while the .json is written) still removes the partial files,
# prints a code and records the failure: never a silent exit.
on_exit() {
  local code=$?
  set +e
  if ((code != 0)) && [[ -n "${HAVE_LOCK:-}" ]]; then
    rm -f "$DIR"/*.partial
    if [[ -z "${REPORTED:-}" ]]; then
      printf 'backup: backup.dump_failed: unexpected error, the backup was not completed; nothing was deleted\n' >&2
      record failed backup.dump_failed "{$(run_details)}"
    fi
  fi
  rm -rf "$WORK"
}

# pg_dump/pg_restore/psql messages name objects, never row values; DETAIL and
# HINT lines (which may quote a value) are dropped.
first_error() {
  [[ -f "$1" ]] || return 0
  grep -v -i -E '(detail|hint|context):' "$1" | grep -i -m 1 -E 'error|fatal|could not' |
    sed -e 's/^[a-z_]*: error: //' -e 's/^[a-z_]*: //' | cut -c 1-300 || true
}

free_kb() { df -Pk "$DIR" | awk 'NR == 2 { print $4 }'; }
mb() { awk -v b="$1" 'BEGIN { printf "%.1f MB", b / 1048576 }'; }
vn_time() { date -u -d "@$(($1 + 7 * 3600))" '+%d/%m/%Y %H:%M'; }
json_field() {
  sed -n "s/^[[:space:]]*\"$1\":[[:space:]]*\"\{0,1\}\([^\",]*\)\"\{0,1\},\{0,1\}[[:space:]]*\$/\1/p" "$2" | head -n 1
}

iso() { date -u -d "@$1" +%Y-%m-%dT%H:%M:%SZ; }

# "backup_kind" and, for a scheduled run, the scheduled time it belongs to.
run_details() {
  printf '"backup_kind":"%s"' "$KIND"
  [[ -z "$SLOT_ISO" ]] || printf ',"slot":"%s"' "$SLOT_ISO"
}

insert_run() {
  psql -X -q -v ON_ERROR_STOP=1 -v outcome="$1" -v code="$2" -v started="$3" -v finished="$4" \
    -v details="$5" -v version="${KITBASE_VERSION:-}" -v build="${KITBASE_BUILD:-}" \
    >/dev/null 2>"$WORK/record.err" <<'SQL'
insert into platform.ops_run (kind, started_at, finished_at, outcome, code, kitbase_version, build, details)
values ('backup', :'started', :'finished', :'outcome', nullif(:'code', ''), nullif(:'version', ''),
  nullif(:'build', ''), :'details'::jsonb);
SQL
}

# One ops_run row per run (ADR-023 §8); the backup itself stands even when the
# row cannot be written. Without the database the row waits in PENDING.
record() {
  local outcome="$1" code="$2" details="$3" finished
  finished="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  if [[ -n "${DB_OK:-}" ]]; then
    insert_run "$outcome" "$code" "$STARTED_ISO" "$finished" "$details" && return 0
    say "backup: warning: could not record this run in platform.ops_run ($(first_error "$WORK/record.err"))" >&2
  fi
  if printf '%s\t%s\t%s\t%s\t%s\n' "$outcome" "$code" "$STARTED_ISO" "$finished" "$details" >>"$PENDING" 2>/dev/null; then
    say "backup: this run will be recorded in platform.ops_run once the database answers" >&2
  else
    say "backup: warning: this run could not be recorded (database and backups folder unavailable)" >&2
  fi
}

# Writes the rows kept in PENDING; rows that still fail go back to PENDING.
# Call with the backups lock held.
flush_pending() {
  [[ -s "$PENDING" || -s "$PENDING.flushing" ]] || return 0
  local batch="$PENDING.flushing" outcome code started finished details written=0
  if [[ -s "$PENDING" ]]; then
    cat "$PENDING" >>"$batch" && rm -f "$PENDING"
  fi
  while IFS=$'\t' read -r outcome code started finished details; do
    [[ -n "$outcome" ]] || continue
    if insert_run "$outcome" "$code" "$started" "$finished" "$details"; then
      written=$((written + 1))
    else
      printf '%s\t%s\t%s\t%s\t%s\n' "$outcome" "$code" "$started" "$finished" "$details" >>"$PENDING"
    fi
  done <"$batch"
  rm -f "$batch"
  ((written == 0)) || say "backup: recorded $written earlier run(s) in platform.ops_run"
}

# Runs "$@" with the backups lock if nobody else holds it; never fails.
locked() {
  [[ -d "$DIR" && -w "$DIR" ]] || return 0
  ( flock -n 9 || exit 0; "$@" ) 9>"$DIR/.lock" || true
}

fail_run() {
  local code="$1" message="$2"
  [[ -z "${HAVE_LOCK:-}" ]] || rm -f "$DIR"/*.partial
  record failed "$code" "{$(run_details),\"free_bytes\":$(($(free_kb) * 1024))}"
  stop "$code" "$message"
}

# A write into the backups folder failed (.json, rename): disk full or broken.
write_failed() {
  local free
  free="$(free_kb)"
  if ((free < FLOOR_KB || free < 1024)); then
    fail_run backup.disk_low "$HOST_DIR is full ($(mb $((free * 1024))) free) while writing $1; stopped, nothing was deleted"
  fi
  fail_run backup.dump_failed "cannot write $1 in $HOST_DIR ($(first_error "$WORK/write.err"))"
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
  if [[ "$KIND" == scheduled ]]; then
    load_schedule
    if [[ -n "${KITBASE_BACKUP_SLOT:-}" ]]; then
      [[ "$KITBASE_BACKUP_SLOT" =~ ^[0-9]+$ ]] || stop backup.usage "KITBASE_BACKUP_SLOT is not a time"
      SLOT_ISO="$(iso "$KITBASE_BACKUP_SLOT")"
    fi
  fi
  local started
  started="$(date -u +%s)"
  STARTED_ISO="$(iso "$started")"
  if [[ ! -d "$DIR" || ! -w "$DIR" ]]; then
    [[ "$KIND" != scheduled ]] || {
      DB_OK=1
      record failed backup.dir_unwritable "{$(run_details)}"
    }
    stop backup.dir_unwritable "cannot write to the backups folder $HOST_DIR"
  fi
  exec 9>"$DIR/.lock"
  if [[ "$KIND" == scheduled ]]; then
    # A backup started by hand may be running: wait for it, then record.
    if ! flock -w "$LOCK_WAIT_SECONDS" 9; then
      DB_OK=1
      fail_run ops.busy "another backup was still running after $LOCK_WAIT_SECONDS s; this scheduled backup did not run"
    fi
  else
    flock -n 9 || stop ops.busy "another backup is running; if a previous command was just interrupted, wait about a minute and run it again"
  fi
  HAVE_LOCK=1
  # Left over by a run that was killed: never valid, we hold the lock.
  rm -f "$DIR"/*.partial

  if ! psql -X -A -t -q -c 'select 1' >/dev/null 2>"$WORK/connect.err"; then
    fail_run backup.db_unreachable "cannot connect to the database ($(first_error "$WORK/connect.err")). Is Kitbase running? See ./kitbase status"
  fi
  DB_OK=1
  flush_pending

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
  {
    cat <<JSON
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
  } >"$DIR/$name.json.partial" 2>"$WORK/write.err" || write_failed "$name.json"
  # The .dump appears first: a .dump without its .json never verifies.
  mv "$partial" "$DIR/$name.dump" 2>"$WORK/write.err" || write_failed "$name.dump"
  if ! mv "$DIR/$name.json.partial" "$DIR/$name.json" 2>"$WORK/write.err"; then
    rm -f "$DIR/$name.dump"
    write_failed "$name.json"
  fi
  # Complete: from here on nothing is partial and a later error is not a
  # failed backup.
  HAVE_LOCK=""
  record ok "" "{$(run_details),\"file\":\"$name.dump\",\"size\":$size,\"duration_ms\":$(((finished - started) * 1000)),\"free_bytes\":$(($(free_kb) * 1024))}"

  say "Backup created: $HOST_DIR/$name.dump"
  say "  Time:    $(vn_time "$started") (Vietnam time)"
  say "  Version: Kitbase $KITBASE_VERSION"
  say "  Size:    $(mb "$size") ($size bytes)"
  say "  Check:   ./kitbase backup verify $HOST_DIR/$name.dump"
  [[ "$KIND" != scheduled ]] || prune_scheduled "$name"
}

# Retention (ADR-023 §6, C14-S03 AC2): keep the KEEP newest scheduled backups,
# the one just made included. Only kind "scheduled" (read from the .json) is
# ever removed: manual, pre-upgrade and pre-restore backups stay. Runs only
# after a backup succeeded and was read back.
prune_scheduled() {
  local current="$1" meta base created
  for meta in "$DIR"/kitbase-*.json; do
    [[ -f "$meta" ]] || continue
    base="$(basename "$meta" .json)"
    [[ "$base" != "$current" && -f "$DIR/$base.dump" ]] || continue
    [[ "$(json_field kind "$meta")" == scheduled ]] || continue
    created="$(json_field created_at "$meta")"
    printf '%s %s\n' "${created:-0}" "$base"
  done | sort -r | tail -n +"$KEEP" | while read -r created base; do
    if rm -f -- "$DIR/$base.dump" "$DIR/$base.json"; then
      say "Removed old scheduled backup: $base.dump (keeping $KEEP)"
    fi
  done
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

# --- Schedule (ADR-023 §6, C14-S03) -----------------------------------------
# Times are seconds since the start of a day in Vietnam time (UTC+7, no
# daylight saving); arithmetic only, so the tests run it with any bash.

# Same rules as KITBASE_BACKUP_HOURS / KITBASE_BACKUP_KEEP in check-config:
# a wrong value stops the service with the variable name and a fixed code.
load_schedule() {
  local hours="${KITBASE_BACKUP_HOURS:-3}" hour seen=" " list
  local one='(0?[0-9]|1[0-9]|2[0-3])'
  [[ "$hours" =~ ^($one,)*$one$ ]] || stop backup.config "KITBASE_BACKUP_HOURS: invalid_format"
  SLOTS=()
  IFS=',' read -r -a list <<<"$hours"
  for hour in "${list[@]}"; do
    hour=$((10#$hour))
    [[ "$seen" != *" $hour "* ]] || stop backup.config "KITBASE_BACKUP_HOURS: invalid_value"
    seen="$seen$hour "
    SLOTS+=($((hour * 3600)))
  done
  KEEP="${KITBASE_BACKUP_KEEP:-14}"
  [[ "$KEEP" =~ ^[1-9][0-9]{0,2}$ ]] || stop backup.config "KITBASE_BACKUP_KEEP: invalid_format"
  # Smoke test only (compose never passes it): times of day in seconds, so a
  # scheduled run can be reached in seconds instead of hours.
  if [[ -n "${KITBASE_BACKUP_TEST_SLOTS:-}" ]]; then
    [[ "$KITBASE_BACKUP_TEST_SLOTS" =~ ^[0-9]{1,5}(,[0-9]{1,5})*$ ]] || stop backup.config "KITBASE_BACKUP_TEST_SLOTS: invalid_format"
    SLOTS=()
    IFS=',' read -r -a list <<<"$KITBASE_BACKUP_TEST_SLOTS"
    for hour in "${list[@]}"; do
      (($((10#$hour)) < DAY)) || stop backup.config "KITBASE_BACKUP_TEST_SLOTS: out_of_range"
      SLOTS+=($((10#$hour)))
    done
  fi
}

# UTC epoch of 00:00 Vietnam time on the day of $1.
vn_day() { echo $((($1 + VN_OFFSET) / DAY * DAY - VN_OFFSET)); }

# First scheduled time strictly after $1.
next_slot() {
  local now="$1" day best="" t s
  day="$(vn_day "$now")"
  for t in "$day" $((day + DAY)); do
    for s in "${SLOTS[@]}"; do
      if ((t + s > now)) && [[ -z "$best" || $((t + s)) -lt "$best" ]]; then best=$((t + s)); fi
    done
  done
  echo "$best"
}

# Last scheduled time at or before $1.
prev_slot() {
  local now="$1" day best="" t s
  day="$(vn_day "$now")"
  for t in $((day - DAY)) "$day"; do
    for s in "${SLOTS[@]}"; do
      if ((t + s <= now)) && [[ -z "$best" || $((t + s)) -gt "$best" ]]; then best=$((t + s)); fi
    done
  done
  echo "$best"
}

# Number of scheduled times in (from, to]; counts at most 400 days.
slots_between() {
  local from="$1" to="$2" day count=0 limit s
  ((to > from)) || {
    echo 0
    return
  }
  day="$(vn_day "$from")"
  limit=$((day + 400 * DAY))
  while ((day <= to && day < limit)); do
    for s in "${SLOTS[@]}"; do
      ((day + s > from && day + s <= to)) && count=$((count + 1))
    done
    day=$((day + DAY))
  done
  echo "$count"
}

describe_slots() {
  local s out=""
  for s in "${SLOTS[@]}"; do
    out="$out${out:+, }$(printf '%02d:%02d' $((s / 3600)) $((s % 3600 / 60)))"
  done
  printf '%s' "$out"
}

# One failed row per missed time (C14-S03 AC6), with the number of scheduled
# times missed since the last one that ran or was recorded.
record_missed() {
  local slot="$1" count="$2"
  KIND=scheduled
  SLOT_ISO="$(iso "$slot")"
  STARTED_ISO="$SLOT_ISO"
  DB_OK=1
  say "backup: backup.missed: the scheduled backup of $(vn_time "$slot") (Vietnam time) did not run ($count missed: Kitbase or the server was off or busy); it is not run late, the next one follows the schedule" >&2
  record failed backup.missed "{$(run_details),\"missed\":$count}"
  KIND=""
  SLOT_ISO=""
}

# Where missed scheduled times are counted from: the last scheduled time that
# ran or was recorded, else (new install) the first migrate. After a restore,
# platform.ops_run holds the history of the backup's time, and the scheduled
# times between then and the restore ran on the data that was replaced: only
# the times since the restore started can have been missed.
missed_ref() {
  local last="$1" first="$2" restored="$3" ref
  ref="${last:-$first}"
  if [[ "$restored" =~ ^[0-9]+$ ]] && { [[ ! "$ref" =~ ^[0-9]+$ ]] || ((restored > ref)); }; then
    ref="$restored"
  fi
  printf '%s' "$ref"
}

# At start: was a scheduled time missed since the last scheduled run (or,
# on a new install, since the first migrate; or since a restore)?
check_missed() {
  locked flush_pending
  local now info last first ref count
  now="$(date -u +%s)"
  if ! info="$(psql -X -A -t -q -F '|' -c "select
      coalesce(extract(epoch from max((details->>'slot')::timestamptz)
        filter (where kind = 'backup' and details->>'backup_kind' = 'scheduled'))::bigint::text, ''),
      coalesce(extract(epoch from min(started_at) filter (where kind = 'migrate'))::bigint::text, '')
    from platform.ops_run" 2>"$WORK/missed.err")"; then
    say "backup: warning: cannot read platform.ops_run to look for a missed scheduled backup ($(first_error "$WORK/missed.err"))" >&2
    return 0
  fi
  IFS='|' read -r last first <<<"$info"
  ref="$(missed_ref "$last" "$first" "$(head -c 32 "$RESTORED" 2>/dev/null || true)")"
  [[ "$ref" =~ ^[0-9]+$ ]] || return 0
  count="$(slots_between "$ref" "$now")"
  ((count == 0)) || record_missed "$(prev_slot "$now")" "$count"
}

nap() {
  sleep "$1" &
  wait $! || true
}

cmd_serve() {
  load_schedule
  trap 'exit 0' TERM INT
  say "backup: schedule: every day at $(describe_slots) (Vietnam time), keeping $KEEP scheduled backups"
  [[ -d "$DIR" && -w "$DIR" ]] || say "backup: warning: cannot write to the backups folder $HOST_DIR" >&2
  check_missed
  local now slot count
  while :; do
    now="$(date -u +%s)"
    slot="$(next_slot "$now")"
    say "backup: next scheduled backup at $(vn_time "$slot") (Vietnam time)"
    while now="$(date -u +%s)" && ((now < slot)); do
      locked flush_pending
      nap $((slot - now < 60 ? slot - now : 60))
    done
    if ((now - slot > GRACE_SECONDS)); then
      record_missed "$(prev_slot "$now")" "$(slots_between $((slot - 1)) "$now")"
    else
      # A child process: a failed backup ends that process, not the schedule.
      KITBASE_BACKUP_SLOT="$slot" bash "${BASH_SOURCE[0]}" backup scheduled || true
      # Scheduled times that passed while this backup ran are missed, too.
      now="$(date -u +%s)"
      count="$(slots_between "$slot" "$now")"
      ((count == 0)) || record_missed "$(prev_slot "$now")" "$count"
    fi
  done
}

command="${1:-}"
[[ $# -gt 0 ]] && shift
case "$command" in
  serve) cmd_serve ;;
  backup) cmd_backup "$@" ;;
  verify) cmd_verify "$@" ;;
  next-slot)
    [[ "${1:-}" =~ ^[0-9]+$ ]] || stop backup.usage "usage: next-slot <epoch>"
    load_schedule
    next_slot "$1"
    ;;
  missed-count)
    [[ "${1:-}" =~ ^[0-9]+$ && "${2:-}" =~ ^[0-9]+$ ]] || stop backup.usage "usage: missed-count <from> <to>"
    load_schedule
    slots_between "$1" "$2"
    ;;
  missed-ref)
    [[ $# -eq 3 ]] || stop backup.usage "usage: missed-ref <last> <first> <restored>"
    missed_ref "$1" "$2" "$3"
    ;;
  *) stop backup.usage "usage: serve | backup <kind> | verify <file.dump>" ;;
esac
