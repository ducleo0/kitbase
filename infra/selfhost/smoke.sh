#!/usr/bin/env bash
# C15-S02 smoke test of the self-host install (ADR-022 §7, §8). Runs in CI
# (job "selfhost-smoke") and on a developer machine with Docker:
#
#   infra/selfhost/smoke.sh
#
# It builds the image, installs the shipped files into a temporary directory,
# drives ./kitbase exactly like an installer, and checks the acceptance
# criteria that can be automated. Caddy uses its internal CA on loopback ports
# (compose.ci.yaml); a real certificate needs a real domain (manual check).
#
# Isolation from other Docker work on the machine: its own compose project
# (kitbase-smoke-*), its own loopback ports, and its own volumes, removed at
# the end (SMOKE_KEEP=1 keeps everything for debugging).
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
here="$root/infra/selfhost"
export COMPOSE_PROJECT_NAME="${SMOKE_PROJECT:-kitbase-smoke-$$}"
export KITBASE_VERSION="${KITBASE_VERSION:-0.0.0-smoke}"
export SMOKE_HTTP_PORT="${SMOKE_HTTP_PORT:-18080}"
export SMOKE_HTTPS_PORT="${SMOKE_HTTPS_PORT:-18443}"
export SMOKE_POSTGRES_PORT="${SMOKE_POSTGRES_PORT:-15439}"
export SMOKE_MAIL_PORT="${SMOKE_MAIL_PORT:-18025}"
# SMTP login of the stand-in mail server. `$` and `#` check that compose and
# check-config read a quoted kitbase.env value the same way.
export SMOKE_SMTP_PASSWORD="sm0ke\$pa#ss-$(openssl rand -hex 8)"
domain="smoke.kitbase.test"
# What the smoke installer types in kitbase.env (AC2: any case is accepted).
typed_domain="Smoke.Kitbase.Test"
image="kitbase:$KITBASE_VERSION"
# C14-S04: the next release the smoke packages and upgrades the install to.
new_version="0.0.1-smoke"
work="$(mktemp -d)"
install="$work/kitbase"
mkdir "$install"
export COMPOSE_FILE="$install/compose.yaml:$install/compose.ci.yaml"

step() { printf '\n== %s\n' "$*"; }
pass() { printf 'PASS %s\n' "$*"; }
die() {
  printf 'FAIL %s\n' "$*" >&2
  exit 1
}
# Every install the smoke creates (the C14-S02 fresh server is a second one).
installs=("$COMPOSE_PROJECT_NAME|$install")
cleanup() {
  local code=$? entry
  if [[ "${SMOKE_KEEP:-}" == 1 ]]; then
    printf '\nKept projects %s in %s\n' "${installs[*]}" "$work"
  else
    for entry in "${installs[@]}"; do
      (cd "${entry#*|}" && COMPOSE_PROJECT_NAME="${entry%%|*}" COMPOSE_FILE="${entry#*|}/compose.yaml:${entry#*|}/compose.ci.yaml" \
        docker compose --env-file kitbase.env down --volumes --remove-orphans >/dev/null 2>&1) || true
    done
    # C14-S04: the next release and the failing-migration image built above.
    docker image rm "kitbase:$new_version" kitbase:0.0.9-smoke >/dev/null 2>&1 || true
    rm -rf "$work"
  fi
  exit "$code"
}
trap cleanup EXIT

kb() { "$install/kitbase" "$@"; }
dc() { docker compose --project-directory "$install" --env-file "$install/kitbase.env" "$@"; }
env_value() { sed -n "s/^$1=//p" "$install/kitbase.env" | tail -n 1 | sed "s/^'\(.*\)'$/\1/"; }
set_env() {
  local tmp="$install/kitbase.env.tmp"
  grep -v "^$1=" "$install/kitbase.env" >"$tmp" || true
  printf '%s=%s\n' "$1" "$2" >>"$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$install/kitbase.env"
}
container() { dc ps --all --quiet "$1" | head -n 1; }
https() {
  curl --silent --show-error --cacert "$work/root.crt" \
    --resolve "$domain:$SMOKE_HTTPS_PORT:127.0.0.1" "$@"
}
url() { printf 'https://%s:%s%s' "$domain" "$SMOKE_HTTPS_PORT" "$1"; }
json() { node -e "const v=JSON.parse(require('fs').readFileSync(0,'utf8'));console.log($1)"; }
secrets_in() {
  local name value
  for name in POSTGRES_PASSWORD KITBASE_APP_DB_PASSWORD KITBASE_SYS_DB_PASSWORD KITBASE_BACKUP_DB_PASSWORD AUTH_SECRET INVITATION_TOKEN_SECRET SMTP_PASSWORD; do
    value="$(env_value "$name")"
    if [[ -n "$value" ]] && grep -qF -- "$value" "$1"; then return 0; fi
  done
  return 1
}

step "Build image $image"
if [[ "${SMOKE_SKIP_BUILD:-}" != 1 ]]; then
  docker build --quiet -f "$here/Dockerfile" \
    --build-arg BUILD_SHA="$(git -C "$root" rev-parse HEAD)" -t "$image" "$root" >/dev/null
fi
docker image inspect "$image" >/dev/null
pass "image built ($(docker image inspect --format '{{.Size}}' "$image" | awk '{printf "%.0f MB", $1/1000000}'))"

step "AC6: image has no test files, fixtures or dev tools (ADR-022 §7)"
leftovers="$(docker run --rm --entrypoint sh "$image" -c '
  cd /app
  ls -d tests 2>/dev/null
  find apps packages -name node_modules -prune -o \( -name "*.test.ts" -o -name "*.test.tsx" -o -name "test-runtime.ts" -o -name "e2e-server.ts" -o -name "playwright.config.ts" -o -name "vitest.config.ts" \) -print
  ls node_modules/.pnpm | grep -E "^(vitest|@vitest|playwright|@playwright|testcontainers|@testcontainers|vite)@" || true
')"
[[ -z "$leftovers" ]] || die "image contains excluded files: $leftovers"
pass "no tests, test helpers, Playwright/Vitest/testcontainers in the image"

step "Prepare an install directory like the release bundle"
cp "$here/compose.yaml" "$here/Caddyfile" "$here/kitbase.env.example" "$here/compose.ci.yaml" "$install/"
install -m 755 "$here/kitbase" "$install/kitbase"
install -m 755 "$here/kitbase-backup.sh" "$install/kitbase-backup.sh"
install -m 755 "$here/kitbase-restore.sh" "$install/kitbase-restore.sh"
printf '{\n  "version": "%s"\n}\n' "$KITBASE_VERSION" >"$install/release.json"
# Same site block as the shipped Caddyfile, plus Caddy's internal CA.
awk '{ print } /^\{\$KITBASE_DOMAIN\} \{$/ { print "\ttls internal" }' "$install/Caddyfile" >"$install/Caddyfile.ci"
grep -q 'tls internal' "$install/Caddyfile.ci" || die "could not derive Caddyfile.ci"
# Certificate of the stand-in SMTP server (compose.ci.yaml): a throwaway CA
# that api and workers trust, a server certificate for the name "mailpit".
tls="$install/smoke-tls"
mkdir "$tls"
cat >"$tls/openssl.cnf" <<'CNF'
[req]
distinguished_name = dn
prompt = no
[dn]
CN = Kitbase smoke CA
[ca]
basicConstraints = critical, CA:TRUE
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
[server]
basicConstraints = CA:FALSE
keyUsage = critical, digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = DNS:mailpit
CNF
openssl req -x509 -new -nodes -newkey rsa:2048 -days 2 -config "$tls/openssl.cnf" -extensions ca \
  -keyout "$tls/ca.key" -out "$tls/ca.crt" 2>/dev/null
openssl req -new -nodes -newkey rsa:2048 -subj /CN=mailpit \
  -keyout "$tls/mailpit.key" -out "$tls/mailpit.csr" 2>/dev/null
openssl x509 -req -days 2 -in "$tls/mailpit.csr" -CA "$tls/ca.crt" -CAkey "$tls/ca.key" -CAcreateserial \
  -extfile "$tls/openssl.cnf" -extensions server -out "$tls/mailpit.crt" 2>/dev/null
# Read by the containers' own users; throwaway keys.
chmod 644 "$tls"/*

step "AC6: compose.yaml ships six services, only caddy publishes ports"
# Placeholder values only: `config` prints them.
sed -e 's/^KITBASE_DOMAIN=$/KITBASE_DOMAIN=example.test/' \
  -e 's/^KITBASE_ADMIN_EMAIL=$/KITBASE_ADMIN_EMAIL=admin@example.test/' -e 's/^SMTP_HOST=$/SMTP_HOST=smtp.example.test/' \
  -e 's/^SMTP_USER=$/SMTP_USER=user/' -e 's/^SMTP_PASSWORD=$/SMTP_PASSWORD=placeholder/' \
  -e 's/^MAIL_FROM_ADDRESS=$/MAIL_FROM_ADDRESS=no-reply@example.test/' \
  -e 's/^KITBASE_BACKUP_DB_PASSWORD=.*/KITBASE_BACKUP_DB_PASSWORD=backup-role-placeholder/' \
  "$install/kitbase.env.example" >"$work/shape.env"
COMPOSE_FILE="$install/compose.yaml" docker compose \
  --project-directory "$install" --env-file "$work/shape.env" config --format json |
  node -e '
    const c = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const names = Object.keys(c.services).sort().join(",");
    if (names !== "api,backup,caddy,migrate,postgres,workers") throw new Error("services: " + names);
    for (const [name, s] of Object.entries(c.services)) {
      if (name !== "caddy" && s.ports?.length) throw new Error(name + " publishes ports");
      const restart = name === "migrate" ? "no" : "unless-stopped";
      if (s.restart !== restart) throw new Error(name + " restart " + s.restart);
    }
    const published = c.services.caddy.ports.map((p) => p.published + "/" + p.protocol).sort().join(",");
    if (published !== "443/tcp,80/tcp") throw new Error("caddy ports " + published);
    if (!c.volumes["postgres-data"]) throw new Error("postgres-data volume missing");
    // C14-S01 / ADR-023 §6: backup uses the database image and digest; the
    // kitbase_backup password reaches the backup service and migrate (which
    // creates the role) only, never api, workers or caddy.
    if (c.services.backup.image !== c.services.postgres.image) throw new Error("backup image " + c.services.backup.image);
    // C14-S03: empty schedule lines in kitbase.env mean 03:00 and 14 backups.
    const schedule = c.services.backup.environment;
    if (schedule.KITBASE_BACKUP_HOURS !== "3" || schedule.KITBASE_BACKUP_KEEP !== "14")
      throw new Error("backup schedule defaults " + schedule.KITBASE_BACKUP_HOURS + "/" + schedule.KITBASE_BACKUP_KEEP);
    for (const [name, s] of Object.entries(c.services)) {
      const holds = Object.values(s.environment ?? {}).some((v) => String(v).includes("backup-role-placeholder"));
      if (holds !== ["backup", "migrate"].includes(name)) throw new Error(name + " backup password: " + holds);
    }
    // Each service gets only its own variables (ADR-022 §4).
    for (const [name, s] of Object.entries(c.services)) {
      const keys = Object.keys(s.environment ?? {});
      const smtp = keys.filter((k) => /^(SMTP_|MAIL_FROM_)/.test(k)).sort().join(",");
      const expected = ["api", "workers"].includes(name)
        ? "MAIL_FROM_ADDRESS,MAIL_FROM_NAME,SMTP_HOST,SMTP_PASSWORD,SMTP_PORT,SMTP_SECURITY,SMTP_USER"
        : "";
      if (smtp !== expected) throw new Error(name + " SMTP variables: " + smtp);
      if (["api", "workers"].includes(name) && keys.includes("POSTGRES_PASSWORD"))
        throw new Error(name + " receives POSTGRES_PASSWORD");
      // C15-S04: only migrate needs the install admin (ADR-022 §4 table).
      if (keys.includes("KITBASE_ADMIN_EMAIL") !== (name === "migrate"))
        throw new Error(name + " KITBASE_ADMIN_EMAIL");
    }
  ' || die "compose.yaml shape"
pass "postgres, migrate, api, workers, backup, caddy; no Mailpit; database not published; SMTP only to api and workers; backup password only to backup and migrate"

step "init creates kitbase.env (mode 600) once"
kb init >/dev/null
[[ "$(stat -c %a "$install/kitbase.env" 2>/dev/null || stat -f %Lp "$install/kitbase.env")" == 600 ]] || die "kitbase.env is not mode 600"
before="$(cksum <"$install/kitbase.env")"
init_out="$(kb init 2>&1)" || die "second init failed: $init_out"
grep -q 'left unchanged' <<<"$init_out" || die "second init did not refuse"
[[ "$(cksum <"$install/kitbase.env")" == "$before" ]] || die "second init changed kitbase.env"
[[ "$(env_value AUTH_SECRET)" =~ ^[0-9a-f]{64}$ ]] || die "AUTH_SECRET not generated"
[[ "$(env_value AUTH_SECRET)" != "$(env_value INVITATION_TOKEN_SECRET)" ]] || die "secrets equal"
pass "secrets generated, file kept on second init"

step "AC2: incomplete configuration stops before anything starts"
expect_refused() {
  local output="$work/refused.log"
  if kb up >"$output" 2>&1; then die "up accepted a bad kitbase.env"; fi
  local line
  for line in "$@"; do grep -qF -- "$line" "$output" || die "missing '$line' in: $(cat "$output")"; done
  ! secrets_in "$output" || die "a secret value was printed"
  [[ -z "$(docker ps --all --quiet --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME")" ]] ||
    die "containers were created"
}
# Template as is: domain, SMTP server, login and sender empty.
expect_refused 'KITBASE_DOMAIN: missing' 'KITBASE_ADMIN_EMAIL: missing' 'SMTP_HOST: missing' 'SMTP_USER: missing' \
  'SMTP_PASSWORD: missing' 'MAIL_FROM_ADDRESS: missing' 'HUONG-DAN-CAI.md'
set_env KITBASE_DOMAIN "https://$domain"
# C15-S04: the install admin, typed with capitals and spaces like a person
# might; migrate stores it normalised.
set_env KITBASE_ADMIN_EMAIL "' Smoke-A@Kitbase.Test '"
set_env SMTP_HOST mailpit
set_env SMTP_PORT 1025
set_env SMTP_SECURITY starttls
set_env SMTP_USER smoke
set_env SMTP_PASSWORD "'$SMOKE_SMTP_PASSWORD'"
set_env MAIL_FROM_ADDRESS no-reply@kitbase.test
set_env MAIL_FROM_NAME "'Kitbase Smoke'"
set_env SMTP_SECURITY none
expect_refused 'SMTP_SECURITY: invalid_value'
set_env SMTP_SECURITY starttls
# C14-S03 AC3: a wrong backup schedule stops the install, naming the item.
set_env KITBASE_BACKUP_HOURS '3,25'
set_env KITBASE_BACKUP_KEEP 0
expect_refused 'KITBASE_BACKUP_HOURS: invalid_format' 'KITBASE_BACKUP_KEEP: invalid_format'
set_env KITBASE_BACKUP_HOURS '3,03'
set_env KITBASE_BACKUP_KEEP ''
expect_refused 'KITBASE_BACKUP_HOURS: invalid_value'
set_env KITBASE_BACKUP_HOURS ''
saved_auth="$(env_value AUTH_SECRET)"
set_env AUTH_SECRET 7f3a9c1e
expect_refused 'KITBASE_DOMAIN: invalid_format' 'AUTH_SECRET: too_short'
set_env AUTH_SECRET "$(env_value INVITATION_TOKEN_SECRET)"
expect_refused 'INVITATION_TOKEN_SECRET: must_differ'
set_env AUTH_SECRET "$saved_auth"
# Typed in capitals, as an installer may copy it. Browsers send the Origin in
# lower case, so the login steps below fail if APP_ORIGIN keeps the capitals.
set_env KITBASE_DOMAIN "$typed_domain"
check_out="$(kb check 2>&1)" || die "check failed: $check_out"
grep -q 'kitbase.env: ok' <<<"$check_out" || die "check rejected a valid kitbase.env"
pass "each problem named with its code, no value printed, nothing created"

step "AC1: one command starts everything, migrate first"
start=$SECONDS
kb up >"$work/up1.log" 2>&1 || {
  cat "$work/up1.log"
  die "first up"
}
pass "up in $((SECONDS - start)) s"
finished="$(docker inspect --format '{{.State.FinishedAt}} {{.State.ExitCode}}' "$(container migrate)")"
[[ "$finished" == *" 0" ]] || die "migrate did not exit 0"
for service in api workers caddy; do
  started="$(docker inspect --format '{{.State.StartedAt}}' "$(container "$service")")"
  [[ "$started" > "${finished% *}" ]] || die "$service started before migrate finished"
done
pass "migrate finished (exit 0) before api, workers and caddy started"
for service in postgres api workers backup caddy; do
  policy="$(docker inspect --format '{{.HostConfig.RestartPolicy.Name}}' "$(container "$service")")"
  [[ "$policy" == unless-stopped ]] || die "$service restart policy $policy"
done

# C14-S03: what the backup service prints when it starts.
vn_at() { node -e 'const d=new Date(Number(process.argv[1])*1000+7*3600e3),p=(n)=>String(n).padStart(2,"0");console.log(`${p(d.getUTCDate())}/${p(d.getUTCMonth()+1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`)' "$1"; }
iso_at() { node -p "new Date($1 * 1000).toISOString().replace('.000Z', 'Z')"; }
backup_log_has() {
  local since="$1" text="$2" deadline=$((SECONDS + 30))
  # grep reads a captured log, not a pipe: under pipefail, `| grep -q` can
  # SIGPIPE the writer and turn a match into a failure.
  until grep -qF -- "$text" <<<"$(dc logs --no-color --since "$since" backup 2>&1)"; do
    ((SECONDS < deadline)) || die "backup service log has no '$text': $(dc logs --no-color --since "$since" backup 2>&1 | tail -n 5)"
    sleep 1
  done
}
step "C14-S03 AC1: with the default configuration the backup service runs at 03:00 Vietnam time"
backup_log_has 2000-01-01T00:00:00Z 'backup: schedule: every day at 03:00 (Vietnam time), keeping 14 scheduled backups'
now_s="$(date -u +%s)"
next_s=$(((now_s + 25200) / 86400 * 86400 - 25200 + 3 * 3600))
((next_s > now_s)) || next_s=$((next_s + 86400))
backup_log_has 2000-01-01T00:00:00Z "backup: next scheduled backup at $(vn_at "$next_s") (Vietnam time)"
pass "next scheduled backup at $(vn_at "$next_s") (Vietnam time, 20:00 UTC), keeping 14"

step "AC3: login page over HTTPS through Caddy"
dc cp caddy:/data/caddy/pki/authorities/local/root.crt "$work/root.crt" >/dev/null
https --dump-header "$work/login.h" --output "$work/login.html" "$(url /login)"
grep -q '^HTTP/[0-9.]* 200' "$work/login.h" || die "login page status: $(head -n 1 "$work/login.h")"
grep -qi '^strict-transport-security: max-age=31536000' "$work/login.h" || die "no HSTS header"
! grep -qi '^alt-svc:.*h3' "$work/login.h" || die "HTTP/3 advertised but 443/udp is not published"
grep -qi '^cache-control: no-cache' "$work/login.h" || die "index.html is cached"
grep -q 'id="root"' "$work/login.html" || die "login page is not the admin"
asset="$(grep -o '/assets/[^"]*\.js' "$work/login.html" | head -n 1)"
https --dump-header "$work/asset.h" --output /dev/null "$(url "$asset")"
grep -qi '^cache-control: public, max-age=31536000, immutable' "$work/asset.h" || die "asset cache header"
redirect="$(curl --silent --output /dev/null --write-out '%{http_code} %{redirect_url}' \
  --resolve "$domain:$SMOKE_HTTP_PORT:127.0.0.1" "http://$domain:$SMOKE_HTTP_PORT/login")"
[[ "$redirect" =~ ^30[178]\ https://$domain ]] || die "http does not redirect to https: $redirect"
pass "200 with a verified certificate, HSTS, no h3, http -> https, admin assets cached"

step "C15-S04: the install admin signs up, strangers cannot, invited people can"
pg_url() { printf 'postgres://%s:%s@127.0.0.1:%s/%s' "$1" "$2" "$SMOKE_POSTGRES_PORT" "${3:-kitbase}"; }
admin="smoke-a@kitbase.test"
invited="smoke-b@kitbase.test"
stranger="smoke-stranger@kitbase.test"
migrate_log="$(docker logs "$(container migrate)" 2>&1)"
grep -q 'Install admin: on the signup allowlist' <<<"$migrate_log" || die "migrate did not add the install admin"
! grep -qi 'smoke-a' <<<"$migrate_log" || die "migrate printed the install admin email"
allowlist="$(dc exec -T postgres psql -U postgres -d kitbase -At -c 'select email from identity.signup_allowlist order by email')"
[[ "$allowlist" == "$admin" ]] || die "signup allowlist after migrate: '$allowlist'"
api_post() { https -X POST -H "Origin: https://$domain" -H 'Content-Type: application/json' "$@"; }
mail_text() {
  local id=""
  for _ in $(seq 1 30); do
    id="$(curl --silent "http://127.0.0.1:$SMOKE_MAIL_PORT/api/v1/search?query=to:$1" | json "v.messages?.[0]?.ID ?? ''")"
    [[ -n "$id" ]] && break
    sleep 1
  done
  [[ -n "$id" ]] || return 1
  curl --silent "http://127.0.0.1:$SMOKE_MAIL_PORT/api/v1/message/$id" | json "v.Subject + '\n' + v.Text"
}
sign_in() {
  local email="$1" jar="$2" text otp
  api_post --fail --output /dev/null --data "{\"email\":\"$email\"}" "$(url /api/auth/login/start)" ||
    die "login/start $email (Origin in lower case, KITBASE_DOMAIN typed $typed_domain)"
  text="$(mail_text "$email")" || die "no login email for $email"
  otp="$(grep -o '[0-9]\{6\}' <<<"$text" | head -n 1)"
  api_post --fail --output /dev/null --cookie-jar "$jar" --data "{\"email\":\"$email\",\"otp\":\"$otp\"}" \
    "$(url /api/auth/sign-in/email-otp)" || die "sign-in $email"
}
create_workspace() {
  api_post --fail --cookie "$1" --data "{\"name\":\"$2\",\"idempotencyKey\":\"$(node -p 'crypto.randomUUID()')\"}" \
    "$(url /api/workspaces)" | json 'v.workspaceId'
}
workspaces=()

# AC1: the admin signs up without an invitation and creates the first workspace.
sign_in "$admin" "$work/a.jar"
workspace="$(create_workspace "$work/a.jar" 'Smoke a')"
[[ "$workspace" =~ ^[0-9a-f-]{36}$ ]] || die "admin could not create a workspace"
workspaces+=("$workspace")
pass "AC1: install admin signed up and created workspace $workspace"

# AC2, AC7: a stranger gets no account, no email, no admin address; the log
# has the event code and no email.
mark="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
sleep 1
refused="$(api_post --write-out ' %{http_code}' --data "{\"email\":\"$stranger\"}" "$(url /api/auth/login/start)")"
[[ "$refused" == '{"code":"SIGNUP_NOT_ALLOWED"} 403' ]] || die "stranger login/start: $refused"
! grep -qi 'smoke-a\|kitbase.test' <<<"$refused" || die "refusal reveals an address"
sleep 2
[[ "$(curl --silent "http://127.0.0.1:$SMOKE_MAIL_PORT/api/v1/search?query=to:$stranger" | json 'v.messages_count ?? v.messages.length')" == 0 ]] ||
  die "a login email was sent to the stranger"
users="$(dc exec -T postgres psql -U postgres -d kitbase -At -c "select count(*) from auth.\"user\" where email = '$stranger'")"
[[ "$users" == 0 ]] || die "an account was created for the stranger"
api_log="$(dc logs --no-color --since "$mark" api 2>&1)"
grep -q '"result":"signup_not_allowed"' <<<"$api_log" || die "refusal not logged with its event code"
! grep -qi 'smoke-stranger' <<<"$api_log" || die "api log contains the refused email"
pass "AC2/AC7: stranger refused (403 SIGNUP_NOT_ALLOWED), no email sent, no account, log has the code only"

# AC3: the admin invites someone; they sign up through the invitation.
api_post --fail --output /dev/null --cookie "$work/a.jar" \
  --data "{\"idempotencyKey\":\"$(node -p 'crypto.randomUUID()')\",\"commands\":[{\"name\":\"identity.invite_member\",\"input\":{\"email\":\"$invited\",\"role\":\"staff\"}}]}" \
  "$(url "/api/w/${workspaces[0]}/commands")" || die "invite $invited"
invite_text="$(mail_text "$invited")" || die "no invitation email for $invited"
token="$(grep -o 'https://[^[:space:]]*/invite/[^[:space:]]*' <<<"$invite_text" | head -n 1 | sed 's#.*/invite/##')"
[[ -n "$token" ]] || die "no invitation link in the email"
sign_in "$invited" "$work/b.jar"
api_post --fail --output /dev/null --cookie "$work/b.jar" --data '{}' "$(url "/api/invitations/$token/accept")" ||
  die "accept invitation"
status="$(https --output /dev/null --write-out '%{http_code}' --cookie "$work/b.jar" "$(url "/api/w/${workspaces[0]}/me")")"
[[ "$status" == 200 ]] || die "invited person is not a member: $status"
pass "AC3: invited person signed up and joined"

# AC4 (Q3 a): anyone with an account may create a workspace of their own.
workspace="$(create_workspace "$work/b.jar" 'Smoke b')"
[[ "$workspace" =~ ^[0-9a-f-]{36}$ ]] || die "invited person could not create a workspace"
workspaces+=("$workspace")
pass "AC4: workspaces ${workspaces[*]}"

# ADR-022 §6: a production API never opens signup, even if someone adds the
# dev switch to compose by hand.
if dc run --rm --no-deps -e SIGNUP_ALLOWLIST_ENABLED=false api >"$work/open-signup.log" 2>&1; then
  die "api started with SIGNUP_ALLOWLIST_ENABLED=false"
fi
grep -q 'SIGNUP_ALLOWLIST_ENABLED: not_allowed_in_production' "$work/open-signup.log" ||
  die "open signup refusal: $(cat "$work/open-signup.log")"
! secrets_in "$work/open-signup.log" || die "a secret value was printed"
pass "api refuses SIGNUP_ALLOWLIST_ENABLED=false in production"

step "AC7 (HTTP): owner A cannot read workspace B"
for path in applications members me; do
  status="$(https --output /dev/null --write-out '%{http_code}' --cookie "$work/a.jar" "$(url "/api/w/${workspaces[1]}/$path")")"
  [[ "$status" == 403 || "$status" == 404 ]] || die "A read B /$path: $status"
done
own="$(https --output /dev/null --write-out '%{http_code}' --cookie "$work/a.jar" "$(url "/api/w/${workspaces[0]}/me")")"
[[ "$own" == 200 ]] || die "A cannot read its own workspace: $own"
pass "A gets 403/404 on B, 200 on A"

# Row count of every table outside pg-boss's own bookkeeping, once the
# workers have finished reacting to the seed (two equal readings in a row).
# platform.ops_run gains a row on every migrate and backup run by design
# (ADR-023 §8), so it is left out.
counts() {
  dc exec -T postgres psql -U postgres -d kitbase -At -c "
    select n.nspname || '.' || c.relname || '=' ||
      (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema', 'pgboss')
      and n.nspname not like 'pg_toast%' and (n.nspname, c.relname) <> ('platform', 'ops_run') order by 1"
}
settled_counts() {
  local previous="" current
  for _ in $(seq 1 30); do
    current="$(counts)"
    [[ "$current" == "$previous" ]] && break
    previous="$current"
    sleep 2
  done
  printf '%s\n' "$current"
}
session_ok() {
  [[ "$(https --output /dev/null --write-out '%{http_code}' --cookie "$work/a.jar" "$(url /api/me)")" == 200 ]]
}
settled_counts >"$work/counts.1"

step "AC5: second up on an install with data"
# C14-S03 AC3: the second up also changes the backup schedule. The hour is
# 12 h away so no scheduled run fires during the rest of the smoke test.
far_hour=$(((($(date -u +%s) + 25200) / 3600 + 12) % 24))
set_env KITBASE_BACKUP_HOURS "$far_hour"
set_env KITBASE_BACKUP_KEEP 20
mark="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
sleep 1
kb up >"$work/up2.log" 2>&1 || {
  cat "$work/up2.log"
  die "second up"
}
backup_log_has "$mark" "backup: schedule: every day at $(printf '%02d:00' "$far_hour") (Vietnam time), keeping 20 scheduled backups"
pass "C14-S03 AC3: backup service follows KITBASE_BACKUP_HOURS=$far_hour, KITBASE_BACKUP_KEEP=20"
# Read the log into a variable first: `docker logs | grep -q` closes the pipe
# early and, under pipefail, SIGPIPE makes a match look like a failure.
migrate_log="$(docker logs --since "$mark" "$(container migrate)" 2>&1)"
grep -q 'Database is up to date' <<<"$migrate_log" ||
  die "second migrate applied something: $(tail -n 5 <<<"$migrate_log")"
settled_counts >"$work/counts.2"
diff "$work/counts.1" "$work/counts.2" || die "row counts changed after the second up"
session_ok || die "session lost after the second up"
pass "no migration re-applied, same rows in every table, session kept"

step "AC4 (simulated reboot): services come back on their own, database last"
dc stop >/dev/null 2>&1
# Docker restarts unless-stopped containers on boot in no particular order:
# start the app first, the database 15 s later.
docker start "$(container api)" "$(container workers)" "$(container backup)" "$(container caddy)" >/dev/null
# The stand-in SMTP server is another machine in real life: back at once.
docker start "$(container mailpit)" >/dev/null
sleep 15
docker start "$(container postgres)" >/dev/null
for service in api workers; do
  deadline=$((SECONDS + 180))
  until [[ "$(docker inspect --format '{{.State.Health.Status}}' "$(container "$service")")" == healthy ]]; do
    ((SECONDS < deadline)) || die "$service did not recover"
    sleep 2
  done
done
https --fail --output /dev/null "$(url /login)" || die "login page after restart"
settled_counts >"$work/counts.3"
diff "$work/counts.1" "$work/counts.3" || die "row counts changed after the restart"
session_ok || die "session lost after the restart"
pass "api and workers recovered after Postgres came back; data and session kept"

step "C14-S01: backup service is up and has nothing to say"
[[ "$(docker inspect --format '{{.State.Status}}' "$(container backup)")" == running ]] || die "backup service is not running"

# Owner A works in the starter kit (contacts, tasks) while backups run.
command_a() {
  https --output "$3" --write-out '%{http_code}' --cookie "$work/a.jar" -X POST \
    -H "Origin: https://$domain" -H 'Content-Type: application/json' \
    --data "{\"idempotencyKey\":\"$(openssl rand -hex 16)\",\"commands\":[{\"name\":\"$1\",\"input\":$2}]}" \
    "$(url "/api/w/${workspaces[0]}/commands")"
}
[[ "$(command_a platform.install_kit '{"kitId":"starter","version":"1.0.0"}' "$work/kit.json")" == 200 ]] ||
  die "install starter kit: $(cat "$work/kit.json")"
# Personal data markers that must never appear in output, logs or ops_run.
probe_name="Backup Probe Customer"
probe_mail="backup-probe"
probe_phone="0987650"
writer() {
  local i=0 code contact
  while [[ ! -f "$work/writer.stop" ]]; do
    i=$((i + 1))
    code="$(command_a contacts.create_contact \
      "{\"name\":\"$probe_name $i\",\"phone\":\"$probe_phone$(printf %03d "$i")\",\"email\":\"$probe_mail-$i@kitbase.test\"}" \
      "$work/writer.contact")"
    contact="$(json 'v.outputs?.[0]?.contactId ?? ""' <"$work/writer.contact")"
    printf '%s\n' "$code" >>"$work/writer.codes"
    # A separate request (own transaction) links a task to the new contact.
    code="$(command_a tasks.create_task "{\"title\":\"Backup probe task $i\",\"contactId\":\"$contact\"}" "$work/writer.task")"
    printf '%s\n' "$code" >>"$work/writer.codes"
  done
}
writes() { [[ -f "$work/writer.codes" ]] && wc -l <"$work/writer.codes" | tr -d ' ' || echo 0; }
vn_now() { node -e 'const d=new Date(Date.now()+7*3600e3),p=(n)=>String(n).padStart(2,"0");console.log(`${p(d.getUTCDate())}/${p(d.getUTCMonth()+1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`)'; }
mode_of() { stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"; }
owner_of() { stat -c %u "$1" 2>/dev/null || stat -f %u "$1"; }
sha256_of() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1; }
backups="$install/backups"
# Backups and anything that could look like one; dot files (.lock, the
# pending ops_run rows of C14-S03) are bookkeeping.
listing() { (cd "$backups" && ls | sort) || true; }
: >"$work/backup-output.log"

step "C14-S01 AC1, AC2: ./kitbase backup while owner A keeps creating contacts and tasks"
rm -f "$work/writer.stop" "$work/writer.codes"
writer &
writer_pid=$!
wait_writes() {
  until (($(writes) >= $1)); do
    kill -0 "$writer_pid" 2>/dev/null || die "writer stopped: $(cat "$work/writer.contact" "$work/writer.task" 2>/dev/null)"
    sleep 0.2
  done
}
wait_writes 6
before_vn="$(vn_now)"
before_writes="$(writes)"
kb backup >"$work/backup1.log" 2>&1 || {
  cat "$work/backup1.log"
  die "backup failed"
}
after_writes="$(writes)"
after_vn="$(vn_now)"
wait_writes $((after_writes + 4))
touch "$work/writer.stop"
wait "$writer_pid" || die "writer failed"
cat "$work/backup1.log" | tee -a "$work/backup-output.log"
((after_writes > before_writes)) || die "no write completed while the backup ran"
[[ -z "$(grep -v '^200$' "$work/writer.codes")" ]] || die "writes failed during the backup: $(sort "$work/writer.codes" | uniq -c)"
dump="$(sed -n 's/^Backup created: //p' "$work/backup1.log")"
[[ "$dump" == "$backups/kitbase-"*"-v$KITBASE_VERSION-manual.dump" && -f "$dump" ]] || die "backup path: '$dump'"
[[ "$(basename "$dump")" =~ ^kitbase-[0-9]{8}T[0-9]{4}Z-v ]] || die "file name: $dump"
grep -Eq "^  Time: +($before_vn|$after_vn) \(Vietnam time\)$" "$work/backup1.log" || die "time is not Vietnam time ($before_vn)"
grep -q "^  Version: Kitbase $KITBASE_VERSION$" "$work/backup1.log" || die "version missing"
size="$(wc -c <"$dump" | tr -d ' ')"
grep -q "^  Size: .*($size bytes)$" "$work/backup1.log" || die "size missing"
json "[v.kind, v.kitbase_version, v.data_version, v.size, v.sha256, v.file, /^\\d{4}_/.test(v.last_migration), /^18/.test(v.postgres_version)].join(' ')" \
  <"${dump%.dump}.json" >"$work/meta.txt"
[[ "$(cat "$work/meta.txt")" == "manual $KITBASE_VERSION $KITBASE_VERSION $size $(sha256_of "$dump") $(basename "$dump") true true" ]] ||
  die "metadata: $(cat "$work/meta.txt")"
pass "$(basename "$dump"): Vietnam time, version, size, path; $((after_writes - before_writes)) writes completed during the backup, all 200"

# Consistency at one point in time: restore into a scratch database on the
# same server; every task's contact must be in the backup too.
dc exec -T postgres psql -U postgres -q -c 'create database kitbase_backup_check' >/dev/null
dc exec -T postgres pg_restore -U postgres -d kitbase_backup_check --exit-on-error <"$dump" ||
  die "the backup does not restore"
check="$(dc exec -T postgres psql -U postgres -d kitbase_backup_check -At -c "
  select (select count(*) from tasks.task t where t.contact_id is not null and not exists (
            select 1 from contacts.contact c where c.workspace_id = t.workspace_id and c.id = t.contact_id))
    || ' ' || (select count(*) from tasks.task where contact_id is not null)
    || ' ' || (select count(*) from pg_constraint where conname = 'task_contact_fk')")"
dc exec -T postgres psql -U postgres -q -c 'drop database kitbase_backup_check' >/dev/null
read -r orphans linked fk <<<"$check"
[[ "$orphans" == 0 && "$linked" -gt 0 && "$fk" == 1 ]] || die "restored backup: $orphans orphan tasks, $linked linked, fk $fk"
pass "restored with its constraints; $linked tasks linked to contacts, none to a missing contact"

step "C14-S01 AC5: only the server administrator can read backups"
[[ "$(mode_of "$backups")" == 700 ]] || die "backups folder mode $(mode_of "$backups")"
for file in "$dump" "${dump%.dump}.json"; do
  [[ "$(mode_of "$file")" == 600 ]] || die "$(basename "$file") mode $(mode_of "$file")"
  [[ "$(owner_of "$file")" == "$(owner_of "$install")" ]] || die "$(basename "$file") owner $(owner_of "$file")"
done
pass "folder 700, files 600, owned by the install owner"

step "C14-S01 AC3: backup verify accepts the backup, rejects a truncated or changed copy"
kb backup verify "$dump" >"$work/verify.log" 2>&1 || die "verify: $(cat "$work/verify.log")"
grep -q "^Backup is valid: $(basename "$dump")$" "$work/verify.log" || die "verify output: $(cat "$work/verify.log")"
cat "$work/verify.log" >>"$work/backup-output.log"
mkdir "$work/copies"
damaged() {
  local name="$1" copy="$work/copies/$1.dump"
  cp "${dump%.dump}.json" "$work/copies/$name.json"
  cp "$dump" "$copy"
  printf '%s' "$copy"
}
truncated="$(damaged truncated)"
head -c "$((size / 2))" "$dump" >"$truncated"
flipped="$(damaged flipped)"
# Change one byte in the middle of the file.
offset=$((size / 2))
byte="$(dd if="$flipped" bs=1 skip="$offset" count=1 2>/dev/null | od -An -tu1 | tr -d ' ')"
printf "$(printf '\\%03o' $(((byte + 1) % 256)))" | dd of="$flipped" bs=1 seek="$offset" conv=notrunc 2>/dev/null
[[ "$(sha256_of "$flipped")" != "$(sha256_of "$dump")" && "$(wc -c <"$flipped" | tr -d ' ')" == "$size" ]] || die "byte not changed"
orphan="$work/copies/no-meta.dump"
cp "$dump" "$orphan"
for copy in "$truncated" "$flipped" "$orphan"; do
  if kb backup verify "$copy" >"$work/verify.log" 2>&1; then die "verify accepted $(basename "$copy")"; fi
  grep -q 'backup.verify_failed' "$work/verify.log" || die "verify output: $(cat "$work/verify.log")"
  cat "$work/verify.log" >>"$work/backup-output.log"
done
pass "valid backup ok; truncated, one byte changed and missing .json reported as backup.verify_failed"

step "C14-S01 AC4: low disk and unreachable database fail cleanly, nothing left that looks valid"
expect_backup_failure() {
  local code="$1"
  shift
  local before after
  before="$(listing)"
  if "$@" >"$work/backup-fail.log" 2>&1; then die "backup succeeded, expected $code"; fi
  cat "$work/backup-fail.log" >>"$work/backup-output.log"
  grep -q "^backup: $code: " "$work/backup-fail.log" || die "expected $code: $(cat "$work/backup-fail.log")"
  after="$(listing)"
  [[ "$after" == "$before" ]] || die "files left after $code: $(diff <(printf '%s\n' "$before") <(printf '%s\n' "$after"))"
}
# Below the 1 GB floor (raised here so any disk is "full").
expect_backup_failure backup.disk_low env KITBASE_BACKUP_FLOOR_MB=100000000 "$install/kitbase" backup
# A disk that really fills up during pg_dump: a 16 KB tmpfs, floor off.
pg_image="$(sed -n 's/^[[:space:]]*image: \(postgres:[^[:space:]]*\)$/\1/p' "$install/compose.yaml" | head -n 1)"
if PGPASSWORD="$(env_value KITBASE_BACKUP_DB_PASSWORD)" docker run --rm --network "${COMPOSE_PROJECT_NAME}_default" \
  --mount type=tmpfs,dst=/backups,tmpfs-size=16384 -v "$install/kitbase-backup.sh:/opt/kitbase/kitbase-backup.sh:ro" \
  -e PGHOST=postgres -e PGDATABASE=kitbase -e PGUSER=kitbase_backup -e PGPASSWORD -e KITBASE_VERSION \
  -e KITBASE_BACKUP_FLOOR_MB=0 --entrypoint bash "$pg_image" \
  -c 'bash /opt/kitbase/kitbase-backup.sh backup manual; code=$?; echo "left: $(ls -A /backups | grep -v "^\.lock$" | tr "\n" " ")"; exit $code' \
  >"$work/backup-full.log" 2>&1; then die "backup succeeded on a full disk"; fi
cat "$work/backup-full.log" >>"$work/backup-output.log"
grep -q '^backup: backup.dump_failed: ' "$work/backup-full.log" || die "full disk: $(cat "$work/backup-full.log")"
grep -qx 'left: ' "$work/backup-full.log" || die "full disk left files: $(cat "$work/backup-full.log")"
session_ok || die "Kitbase stopped working after the disk errors"
dc stop postgres >/dev/null 2>&1
expect_backup_failure backup.db_unreachable "$install/kitbase" backup
dc start postgres >/dev/null 2>&1
for service in api workers; do
  deadline=$((SECONDS + 180))
  until [[ "$(docker inspect --format '{{.State.Health.Status}}' "$(container "$service")")" == healthy ]] && session_ok; do
    ((SECONDS < deadline)) || die "$service did not recover after the database came back"
    sleep 2
  done
done
pass "backup.disk_low, backup.dump_failed (disk full), backup.db_unreachable; no file left; Kitbase keeps working"

step "C14-S01 AC6, ADR-023 §8: no personal data or secret in output, logs or ops_run"
dc logs --no-color backup >>"$work/backup-output.log" 2>&1
dc exec -T postgres psql -U postgres -d kitbase -At -c \
  "select kind, outcome, coalesce(code, '-'), kitbase_version, details from platform.ops_run order by finished_at" \
  >"$work/ops-run.txt"
cat "$work/ops-run.txt" >>"$work/backup-output.log"
for marker in "$probe_name" "$probe_mail" "$probe_phone" "smoke-a@kitbase.test" "smoke-b@kitbase.test" "Smoke a" "Smoke b" "Backup probe task"; do
  ! grep -qiF -- "$marker" "$work/backup-output.log" || die "'$marker' appears in backup output, logs or ops_run"
done
! secrets_in "$work/backup-output.log" || die "a secret value was printed"
grep -q "^backup|ok|-|$KITBASE_VERSION|" "$work/ops-run.txt" || die "no ok backup run in ops_run"
grep -q '^backup|failed|backup.disk_low|' "$work/ops-run.txt" || die "no failed disk_low run in ops_run"
grep -q "^migrate|ok|-|$KITBASE_VERSION|" "$work/ops-run.txt" || die "no migrate run in ops_run"
pass "file names, sizes, versions and codes only"

step "C14-S03 AC4: a failure recorded while the database was down reaches ops_run once it is back"
# The backup.db_unreachable run above could not write its ops_run row; it
# waited in .ops_run-pending and the running backup service writes it.
sql() { dc exec -T postgres psql -U postgres -d kitbase -At -c "$1"; }
deadline=$((SECONDS + 150))
until [[ ! -e "$backups/.ops_run-pending" ]] &&
  [[ "$(sql "select count(*) from platform.ops_run where kind = 'backup' and code = 'backup.db_unreachable' and details->>'backup_kind' = 'manual'")" -ge 1 ]]; do
  ((SECONDS < deadline)) || die "db_unreachable run not recorded: $(ls -A "$backups")"
  sleep 3
done
pass "backup.db_unreachable recorded in ops_run, pending file gone"

step "C14-S03 AC1, AC2: a scheduled run backs up like S01 and keeps only the newest scheduled backups"
dc stop backup >/dev/null 2>&1
# Older backups of each kind: three scheduled, one pre-upgrade (copies of the
# S01 backup with their own .json).
seed() {
  local base="kitbase-$1-v$KITBASE_VERSION-$2"
  cp "$dump" "$backups/$base.dump"
  node -e 'const [f, file, kind, at] = process.argv.slice(1); const v = JSON.parse(require("fs").readFileSync(f, "utf8"));
    console.log(JSON.stringify({ ...v, file, kind, created_at: at }, null, 2))' \
    "${dump%.dump}.json" "$base.dump" "$2" "$3" >"$backups/$base.json"
  chmod 600 "$backups/$base.dump" "$backups/$base.json"
}
seed 20260101T2000Z scheduled 2026-01-01T20:00:00Z
seed 20260102T2000Z scheduled 2026-01-02T20:00:00Z
seed 20260103T2000Z scheduled 2026-01-03T20:00:00Z
seed 20260101T1900Z pre-upgrade 2026-01-01T19:00:00Z
scheduler_name="$COMPOSE_PROJECT_NAME-scheduler"
# The backup service with times of day in seconds (KITBASE_BACKUP_TEST_SLOTS,
# test only) instead of hours; same image, script, role and folder.
scheduler() {
  local slots="$1" keep="$2"
  shift 2
  KITBASE_BACKUP_UID="$(id -u)" KITBASE_BACKUP_GID="$(id -g)" dc run -d --rm --no-deps --name "$scheduler_name" \
    -e KITBASE_BACKUP_TEST_SLOTS="$slots" -e KITBASE_BACKUP_KEEP="$keep" -e KITBASE_BACKUP_HOST_DIR="$backups" \
    "$@" backup serve >/dev/null
}
stop_scheduler() {
  docker logs "$scheduler_name" >"$1" 2>&1 || true
  docker rm -f "$scheduler_name" >/dev/null 2>&1 || true
  cat "$1" >>"$work/backup-output.log"
}
sod() { echo $((($1 + 25200) % 86400)); }
wait_run() {
  local where="$1" deadline=$((SECONDS + ${2:-120}))
  until [[ "$(sql "select count(*) from platform.ops_run where kind = 'backup' and $where")" -ge 1 ]]; do
    ((SECONDS < deadline)) || die "no ops_run row where $where: $(docker logs "$scheduler_name" 2>&1 | tail -n 5)"
    sleep 2
  done
}
slot=$(($(date -u +%s) + 25))
scheduler "$(sod "$slot")" 2
wait_run "outcome = 'ok' and details->>'backup_kind' = 'scheduled' and details->>'slot' = '$(iso_at "$slot")'"
deadline=$((SECONDS + 30))
until grep -q 'Removed old scheduled backup: kitbase-20260101T2000Z' <<<"$(docker logs "$scheduler_name" 2>&1)"; do
  ((SECONDS < deadline)) || die "old scheduled backups not removed: $(docker logs "$scheduler_name" 2>&1 | tail -n 8)"
  sleep 1
done
stop_scheduler "$work/scheduler1.log"
grep -qF "backup: next scheduled backup at $(vn_at "$slot") (Vietnam time)" "$work/scheduler1.log" || die "scheduler log: $(cat "$work/scheduler1.log")"
scheduled="$(sed -n "s|^Backup created: $backups/||p" "$work/scheduler1.log")"
[[ "$scheduled" =~ ^kitbase-[0-9]{8}T[0-9]{4}Z-v.*-scheduled\.dump$ ]] || die "scheduled backup name: '$scheduled'"
expected="$(printf '%s\n' "$(basename "$dump")" "$(basename "${dump%.dump}.json")" \
  "kitbase-20260101T1900Z-v$KITBASE_VERSION-pre-upgrade.dump" "kitbase-20260101T1900Z-v$KITBASE_VERSION-pre-upgrade.json" \
  "kitbase-20260103T2000Z-v$KITBASE_VERSION-scheduled.dump" "kitbase-20260103T2000Z-v$KITBASE_VERSION-scheduled.json" \
  "$scheduled" "${scheduled%.dump}.json" | sort)"
[[ "$(listing)" == "$expected" ]] || die "after the scheduled run: $(diff <(printf '%s\n' "$expected") <(listing))"
for file in "$backups/$scheduled" "$backups/${scheduled%.dump}.json"; do
  [[ "$(mode_of "$file")" == 600 && "$(owner_of "$file")" == "$(owner_of "$install")" ]] || die "$(basename "$file") mode/owner"
done
[[ "$(json 'v.kind' <"$backups/${scheduled%.dump}.json")" == scheduled ]] || die "scheduled .json kind"
kb backup verify "$backups/$scheduled" >"$work/verify.log" 2>&1 || die "verify scheduled: $(cat "$work/verify.log")"
[[ "$(sql "select details->>'file' from platform.ops_run where kind = 'backup' and details->>'slot' = '$(iso_at "$slot")'")" == "$scheduled" ]] ||
  die "ops_run row of the scheduled run"
pass "scheduled backup $scheduled at $(vn_at "$slot") verified; 2 oldest scheduled removed; manual and pre-upgrade kept"

step "C14-S03 AC4, AC5: a failed scheduled run is recorded and deletes nothing"
before="$(listing)"
slot=$(($(date -u +%s) + 20))
# Floor raised so the disk counts as below the safe level and then full;
# keep 1, so a deletion after the failure would show.
scheduler "$(sod "$slot")" 1 -e KITBASE_BACKUP_FLOOR_MB=100000000
wait_run "outcome = 'failed' and code = 'backup.disk_low' and details->>'slot' = '$(iso_at "$slot")'" 90
sleep 2
stop_scheduler "$work/scheduler2.log"
grep -q '^backup: backup.disk_low: ' "$work/scheduler2.log" || die "scheduler log: $(cat "$work/scheduler2.log")"
[[ "$(listing)" == "$before" ]] || die "files changed after a failed run: $(diff <(printf '%s\n' "$before") <(listing))"
[[ "$(sql "select details->>'file' from platform.ops_run where kind = 'backup' and outcome = 'ok' order by finished_at desc limit 1")" == "$scheduled" ]] ||
  die "last successful backup in ops_run is not $scheduled"
session_ok || die "Kitbase stopped working after the failed scheduled run"
pass "backup.disk_low recorded with its scheduled time; last success still $scheduled; no file removed; Kitbase works"

step "C14-S03 AC6: a scheduled time missed while the service was down is recorded, not run late"
# A time of day just passed, after the failed run's time above (the last one
# recorded), so exactly one scheduled time was missed.
failed_slot="$slot"
sleep 3
now_s="$(date -u +%s)"
missed_slot=$((now_s - 2))
((missed_slot > failed_slot)) || die "missed time $missed_slot is not after $failed_slot"
far_slot=$((now_s + 43200))
scheduler "$(sod "$missed_slot"),$(sod "$far_slot")" 14
wait_run "outcome = 'failed' and code = 'backup.missed' and details->>'slot' = '$(iso_at "$missed_slot")' and details->>'missed' = '1'" 30
sleep 3
stop_scheduler "$work/scheduler3.log"
[[ "$(listing)" == "$before" ]] || die "a backup ran late: $(diff <(printf '%s\n' "$before") <(listing))"
grep -q '^backup: backup.missed: ' "$work/scheduler3.log" || die "scheduler log: $(cat "$work/scheduler3.log")"
grep -qF "backup: next scheduled backup at $(vn_at "$far_slot") (Vietnam time)" "$work/scheduler3.log" ||
  die "next run is not the next scheduled time: $(cat "$work/scheduler3.log")"
dc start backup >/dev/null 2>&1
for marker in "$probe_name" "$probe_mail" "$probe_phone" "smoke-a@kitbase.test" "smoke-b@kitbase.test" "Smoke a" "Smoke b" "Backup probe task"; do
  ! grep -qiF -- "$marker" "$work/backup-output.log" || die "'$marker' appears in scheduler output"
done
! secrets_in "$work/backup-output.log" || die "a secret value was printed"
pass "backup.missed (1) recorded for $(vn_at "$missed_slot"); no late backup; next run at $(vn_at "$far_slot")"

step "./kitbase jobs lists background job failures"
kb jobs >"$work/jobs.json" 2>"$work/jobs.err" || die "jobs: $(cat "$work/jobs.err")"
# The list is the last line; earlier lines are the CLI's own JSON logs.
tail -n 1 "$work/jobs.json" | json 'Array.isArray(v) || process.exit(1)' >/dev/null ||
  die "jobs did not print a JSON list"
pass "jobs list ran in a one-off container"

step "./kitbase mail-test sends through the customer's SMTP server (ADR-022 §5)"
recipient="smoke-mail-test@kitbase.test"
kb mail-test "$recipient" >"$work/mail-test.log" 2>&1 || die "mail-test: $(cat "$work/mail-test.log")"
grep -qx 'mail-test: sent' "$work/mail-test.log" || die "mail-test output: $(cat "$work/mail-test.log")"
! grep -qF -- "$recipient" "$work/mail-test.log" || die "mail-test printed the recipient"
! secrets_in "$work/mail-test.log" || die "mail-test printed a secret"
delivered=""
for _ in $(seq 1 15); do
  delivered="$(curl --silent "http://127.0.0.1:$SMOKE_MAIL_PORT/api/v1/search?query=to:$recipient" |
    json '(v.messages?.[0]?.From?.Address ?? "") + " " + (v.messages?.[0]?.From?.Name ?? "")')"
  [[ "$delivered" == "no-reply@kitbase.test Kitbase Smoke" ]] && break
  sleep 1
done
[[ "$delivered" == "no-reply@kitbase.test Kitbase Smoke" ]] || die "mail-test message not delivered as MAIL_FROM: '$delivered'"
saved_password="$(env_value SMTP_PASSWORD)"
set_env SMTP_PASSWORD "wrong-$(openssl rand -hex 8)"
if kb mail-test "$recipient" >"$work/mail-test.log" 2>&1; then die "mail-test passed with a wrong password"; fi
grep -q '^mail-test: auth_failed' "$work/mail-test.log" || die "wrong password: $(cat "$work/mail-test.log")"
! secrets_in "$work/mail-test.log" || die "mail-test printed a secret"
set_env SMTP_PASSWORD "'$saved_password'"
pass "sent over STARTTLS with login and a verified certificate; wrong password -> auth_failed; nothing secret printed"

step "ADR-022 §3: a forged X-Forwarded-For does not escape the per-IP limit"
statuses=""
for i in $(seq 1 31); do
  statuses+="$(https --output /dev/null --write-out '%{http_code}' -X POST \
    -H "Origin: https://$domain" -H 'Content-Type: application/json' \
    -H "X-Forwarded-For: 198.51.100.$i" \
    --data '{"email":"smoke-a@kitbase.test","otp":"000000"}' "$(url /api/auth/sign-in/email-otp)") "
done
[[ "$statuses" == *429* ]] || die "no 429 with forged addresses: $statuses"
pass "limit reached despite 31 different forged addresses"

step "AC7: C01-S09 isolation suite on this install's Postgres server"
snapshots="$(cd "$root" && node --import tsx --input-type=module -e "
  import('./apps/api/src/composition.ts').then(({ createProductRegistry }) =>
    console.log(createProductRegistry().snapshots().map((s) => s.kind + ':' + s.id + '@' + s.version).sort().join(',')));
")"
(
  cd "$root"
  KITBASE_ISOLATION_SERVER_URL="$(pg_url postgres "$(env_value POSTGRES_PASSWORD)" postgres)" \
    KITBASE_ISOLATION_APP_PASSWORD="$(env_value KITBASE_APP_DB_PASSWORD)" \
    KITBASE_ISOLATION_SYS_PASSWORD="$(env_value KITBASE_SYS_DB_PASSWORD)" \
    KITBASE_ISOLATION_BACKUP_PASSWORD="$(env_value KITBASE_BACKUP_DB_PASSWORD)" \
    pnpm exec vitest run tests/contract/tenant-isolation.test.ts
  KITBASE_INSTALL_DATABASE_URL="$(pg_url postgres "$(env_value POSTGRES_PASSWORD)")" \
    KITBASE_INSTALL_APP_DATABASE_URL="$(pg_url kitbase_app "$(env_value KITBASE_APP_DB_PASSWORD)")" \
    KITBASE_INSTALL_WORKSPACES="${workspaces[0]},${workspaces[1]}" \
    KITBASE_INSTALL_SNAPSHOTS="$snapshots" \
    pnpm exec vitest run --config tests/selfhost/vitest.config.ts
) || die "isolation checks"
pass "C01-S09 suite and install database checks"

# ---------------------------------------------------------------------------
# C14-S02: restore (ADR-023 §7)
# ---------------------------------------------------------------------------
psql_install() { dc exec -T postgres psql -U postgres -d "${2:-kitbase}" -At -c "$1"; }
databases() { psql_install "select string_agg(datname, ',' order by datname) from pg_database where datname like 'kitbase%'" postgres; }
mail_total() { curl --silent "http://127.0.0.1:$SMOKE_MAIL_PORT/api/v1/messages?limit=1" | json 'v.total'; }
vn_of() { node -e 'const d=new Date(Date.parse(process.argv[1])+7*3600e3),p=(n)=>String(n).padStart(2,"0");console.log(`${p(d.getUTCDate())}/${p(d.getUTCMonth()+1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`)' "$1"; }
without_sessions() { grep -v -E '^auth\.(session|verification)=' "$1"; }
started_at() { docker inspect --format '{{.State.StartedAt}}' "$(container "$1")"; }
confirm="$(tr '[:upper:]' '[:lower:]' <<<"$typed_domain")"
: >"$work/restore-output.log"

step "C14-S02: reference backup of a settled install"
settled_counts >"$work/counts.ref.before"
kb backup >"$work/ref-backup.log" 2>&1 || die "reference backup: $(cat "$work/ref-backup.log")"
settled_counts >"$work/counts.ref"
diff "$work/counts.ref.before" "$work/counts.ref" || die "data changed while taking the reference backup"
ref="$(sed -n 's/^Backup created: //p' "$work/ref-backup.log")"
[[ -f "$ref" && -f "${ref%.dump}.json" ]] || die "reference backup: '$ref'"
ref_vn="$(vn_of "$(json 'v.created_at' <"${ref%.dump}.json")")"
pass "$(basename "$ref") taken at $ref_vn (Vietnam time)"

step "C14-S02 AC4: a damaged, foreign or wrong-version backup is refused before anything changes"
expect_restore_refused() {
  local code="$1" file="$2" output="$work/restore-refused.log"
  shift 2
  if printf '%s\n' "$confirm" | kb restore "$file" >"$output" 2>&1; then die "restore accepted $(basename "$file"), expected $code"; fi
  cat "$output" >>"$work/restore-output.log"
  grep -q "^restore: $code: " "$output" || die "expected $code: $(cat "$output")"
  grep -q 'nothing was changed' "$output" || die "$code: does not say nothing changed: $(cat "$output")"
  ! grep -q 'Type the domain' "$output" || die "$code: asked for confirmation before refusing"
  local text
  for text in "$@"; do grep -qF -- "$text" "$output" || die "$code: missing '$text' in: $(cat "$output")"; done
  [[ "$(databases)" == kitbase ]] || die "$code: databases now $(databases)"
}
mkdir "$work/restore-copies"
copy_of() {
  cp "$ref" "$work/restore-copies/$1.dump"
  json "JSON.stringify({ ...v, file: '$1.dump' }, null, 2)" <"${ref%.dump}.json" >"$work/restore-copies/$1.json"
  printf '%s' "$work/restore-copies/$1.dump"
}
cut_copy="$(copy_of truncated)"
head -c "$(($(wc -c <"$ref") / 2))" "$ref" >"$cut_copy"
expect_restore_refused restore.checksum "$cut_copy" 'truncated or changed'
lone="$(copy_of no-json)"
rm "${lone%.dump}.json"
expect_restore_refused restore.not_kitbase "$lone" 'no-json.json is missing'
newer="$(copy_of newer)"
json "JSON.stringify({ ...v, data_version: '99.0.0' }, null, 2)" <"${newer%.dump}.json" >"$work/newer.json"
mv "$work/newer.json" "${newer%.dump}.json"
expect_restore_refused restore.backup_newer "$newer" 'install Kitbase 99.0.0'
cp "$install/release.json" "$work/release.json.saved"
printf '{\n  "version": "%s",\n  "minUpgradeFrom": "0.0.1"\n}\n' "$KITBASE_VERSION" >"$install/release.json"
expect_restore_refused restore.backup_too_old "$ref" "install Kitbase $KITBASE_VERSION, restore there" 'Kitbase 0.0.1 or newer'
cp "$work/release.json.saved" "$install/release.json"
# A real pg_dump with a matching .json, but of a database that is not Kitbase.
foreign="$work/restore-copies/foreign.dump"
dc exec -T postgres pg_dump -U postgres -Fc -d postgres >"$foreign"
json "JSON.stringify({ ...v, file: 'foreign.dump', size: $(wc -c <"$foreign" | tr -d ' '), sha256: '$(sha256_of "$foreign")' }, null, 2)" \
  <"${ref%.dump}.json" >"${foreign%.dump}.json"
expect_restore_refused restore.not_kitbase "$foreign" 'does not hold a Kitbase database'
settled_counts >"$work/counts.refused"
diff "$work/counts.ref" "$work/counts.refused" || die "data changed after refused restores"
session_ok || die "session lost after refused restores"
pass "restore.checksum, restore.not_kitbase (no .json, foreign dump), restore.backup_newer, restore.backup_too_old; data, session and services untouched"

step "C14-S02 AC2: the command names the point in time and changes nothing without the domain"
for answer in "wrong.example.test" ""; do
  before_files="$(listing)"
  if printf '%s\n' "$answer" | kb restore "$ref" >"$work/restore-decline.log" 2>&1; then die "restore ran with answer '$answer'"; fi
  cat "$work/restore-decline.log" >>"$work/restore-output.log"
  grep -q 'REPLACES ALL CURRENT DATA' "$work/restore-decline.log" || die "no replace warning: $(cat "$work/restore-decline.log")"
  grep -qF "with the data of $ref_vn (Vietnam time)" "$work/restore-decline.log" || die "backup time $ref_vn not shown: $(cat "$work/restore-decline.log")"
  grep -q '2 workspace(s)' "$work/restore-decline.log" || die "workspace count not shown"
  grep -q '^kitbase: restore.not_confirmed: ' "$work/restore-decline.log" || die "not refused: $(cat "$work/restore-decline.log")"
  [[ "$(listing)" == "$before_files" ]] || die "files created without confirmation"
done
if kb restore "$ref" </dev/null >"$work/restore-decline.log" 2>&1; then die "restore ran without any input"; fi
settled_counts >"$work/counts.declined"
diff "$work/counts.ref" "$work/counts.declined" || die "data changed without confirmation"
session_ok || die "session lost without confirmation"
pass "backup time $ref_vn and workspace count shown; wrong, empty or no answer -> restore.not_confirmed, nothing changed"

step "C14-S02 (ADR-023 §7): --drill restores into a throwaway database while Kitbase keeps running"
api_started="$(started_at api)"
kb restore --drill "$ref" >"$work/drill.log" 2>&1 </dev/null || die "drill: $(cat "$work/drill.log")"
cat "$work/drill.log" | tee -a "$work/restore-output.log"
grep -q '^Drill passed in [0-9]* s: workspaces=2 tables=[0-9]* migrations=[0-9]*; migrate and startup check ok' "$work/drill.log" ||
  die "drill output: $(cat "$work/drill.log")"
[[ "$(started_at api)" == "$api_started" ]] || die "drill restarted the api"
[[ "$(databases)" == kitbase ]] || die "drill left databases: $(databases)"
session_ok || die "session lost during the drill"
psql_install "select kind || '|' || outcome from platform.ops_run where kind = 'drill'" | grep -qx 'drill|ok' || die "no drill row in ops_run"
pass "drill ok, api not restarted, no database left, ops_run drill|ok"

step "C14-S02 AC5: a restore failing after the stop puts Kitbase back on the current data"
# A backup whose data is newer than this build in a way the .json does not
# say (an unknown migration): checks pass, migrate refuses the copy.
psql_install 'create database kitbase_forge' postgres >/dev/null
dc exec -T postgres pg_restore -U postgres -d kitbase_forge --exit-on-error <"$ref" || die "forge restore"
psql_install "insert into platform.kysely_migration (name, timestamp) values ('9999_from_the_future', now())" kitbase_forge >/dev/null
forged="$work/restore-copies/forged.dump"
dc exec -T postgres pg_dump -U postgres -Fc -d kitbase_forge >"$forged"
psql_install 'drop database kitbase_forge' postgres >/dev/null
json "JSON.stringify({ ...v, file: 'forged.dump', size: $(wc -c <"$forged" | tr -d ' '), sha256: '$(sha256_of "$forged")' }, null, 2)" \
  <"${ref%.dump}.json" >"${forged%.dump}.json"
if printf '%s\n' "$confirm" | kb restore "$forged" >"$work/restore-failed.log" 2>&1; then die "forged restore succeeded"; fi
cat "$work/restore-failed.log" >>"$work/restore-output.log"
grep -q '^kitbase: restore.failed: .*the current data is unchanged$' "$work/restore-failed.log" || die "failed restore: $(cat "$work/restore-failed.log")"
grep -q 'corrupted migrations' "$work/restore-failed.log" || die "migrate reason not shown: $(cat "$work/restore-failed.log")"
for service in api workers backup caddy; do
  [[ "$(docker inspect --format '{{.State.Status}}' "$(container "$service")")" == running ]] || die "$service not running again"
done
[[ "$(databases)" == kitbase ]] || die "failed restore left databases: $(databases)"
settled_counts >"$work/counts.failed"
diff "$work/counts.ref" "$work/counts.failed" || die "data changed after a failed restore"
session_ok || die "session lost after a failed restore"
psql_install "select outcome || '|' || code from platform.ops_run where kind = 'restore'" | grep -qx 'failed|restore.failed' ||
  die "no failed restore row in ops_run"
pass "restore.failed, kitbase_restore removed, services and session back on the unchanged data"

step "C14-S02 AC1, AC3, AC7: restore on the same server after more work"
# Work after the reference backup: lost by the restore, kept in pre-restore.
[[ "$(command_a contacts.create_contact '{"name":"After backup probe"}' "$work/after.json")" == 200 ]] || die "contact after backup"
contacts_after="$(psql_install 'select count(*) from contacts.contact')"
# A login code issued before the restore (AC7): must not work afterwards.
admin_mails() { curl --silent "http://127.0.0.1:$SMOKE_MAIL_PORT/api/v1/search?query=to:$admin" | json 'v.messages_count'; }
admin_before="$(admin_mails)"
api_post --fail --output /dev/null --data "{\"email\":\"$admin\"}" "$(url /api/auth/login/start)" || die "login/start before restore"
for _ in $(seq 1 30); do
  (($(admin_mails) > admin_before)) && break
  sleep 1
done
old_otp="$(mail_text "$admin" | grep -o '[0-9]\{6\}' | head -n 1)" || true
[[ "$old_otp" =~ ^[0-9]{6}$ ]] || die "no login code before the restore"
mails_before="$(mail_total)"

# AC5 again: the command is killed after the stop, before the switch.
printf '%s\n' "$confirm" | "$install/kitbase" restore "$ref" >"$work/restore-killed.log" 2>&1 &
restore_pid=$!
deadline=$((SECONDS + 300))
until [[ "$(databases)" == *kitbase_restore* ]]; do
  ((SECONDS < deadline)) || die "kitbase_restore never appeared: $(cat "$work/restore-killed.log")"
  kill -0 "$restore_pid" 2>/dev/null || die "restore ended before it could be killed: $(cat "$work/restore-killed.log")"
  sleep 0.2
done
kill -9 "$restore_pid"
wait "$restore_pid" 2>/dev/null || true
# Its one-off container (pg_restore or migrate) finishes on its own.
deadline=$((SECONDS + 180))
while [[ -n "$(docker ps --quiet --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME" --filter label=com.docker.compose.oneoff=True)" ]]; do
  ((SECONDS < deadline)) || die "one-off containers still running"
  sleep 1
done
# The operation lock (ADR-023 §2) is an flock on an open file, inherited by
# the killed command's children: the docker compose client keeps it until it
# has removed its container, a moment after `docker ps` stops listing it.
# Without flock (macOS) the lock names the dead PID and is taken over.
deadline=$((SECONDS + 60))
while command -v flock >/dev/null 2>&1 && ! flock -n "$install/.ops.lock" true; do
  ((SECONDS < deadline)) || die "operation lock still held after the killed restore: $(ps -eo pid,ppid,args | grep -E 'docker|kitbase' | grep -v grep)"
  sleep 1
done
cat "$work/restore-killed.log" >>"$work/restore-output.log"
for service in api caddy; do
  [[ "$(docker inspect --format '{{.State.Status}}' "$(container "$service")")" != running ]] || die "$service is open with a half-done restore"
done
! https --max-time 5 --output /dev/null "$(url /login)" 2>/dev/null || die "the login page answers during a half-done restore"
[[ "$(psql_install 'select count(*) from contacts.contact')" == "$contacts_after" ]] || die "kitbase changed by the killed restore"
pass "killed after the stop: nothing open to users, kitbase unchanged"

mark="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
start=$SECONDS
printf '%s\n' "$confirm" | kb restore "$ref" >"$work/restore.log" 2>&1 || die "restore: $(cat "$work/restore.log")"
restore_seconds=$((SECONDS - start))
cat "$work/restore.log" | tee -a "$work/restore-output.log"
grep -q "^Restore finished in [0-9]* s: data of $ref_vn (Vietnam time), Kitbase $KITBASE_VERSION.$" "$work/restore.log" || die "restore summary"
pre="$(sed -n 's/^  Data before the restore: //p' "$work/restore.log")"
[[ "$pre" == "$backups/kitbase-"*"-pre-restore"*.dump && -f "$pre" ]] || die "pre-restore backup: '$pre'"
grep -q '^New reference backup:$' "$work/restore.log" || die "no reference backup after the restore"
[[ "$(grep -c '^Backup created: ' "$work/restore.log")" == 2 ]] || die "pre-restore and reference backups not both created"
# AC1: the data of the backup, every table; sessions and login codes revoked.
settled_counts >"$work/counts.restored"
diff <(without_sessions "$work/counts.ref") <(without_sessions "$work/counts.restored") || die "restored rows differ from the backup"
grep -qx 'auth.session=0' "$work/counts.restored" || die "sessions not revoked"
grep -qx 'auth.verification=0' "$work/counts.restored" || die "login codes not revoked"
# AC3: the pre-restore backup holds the work done after the reference backup.
psql_install 'create database kitbase_pre_check' postgres >/dev/null
dc exec -T postgres pg_restore -U postgres -d kitbase_pre_check --exit-on-error <"$pre" || die "pre-restore backup does not restore"
[[ "$(psql_install 'select count(*) from contacts.contact' kitbase_pre_check)" == "$contacts_after" ]] || die "pre-restore backup lacks the later work"
psql_install 'drop database kitbase_pre_check' postgres >/dev/null
[[ "$(databases)" =~ ^kitbase,kitbase_before_restore_[0-9]{8}_[0-9]{6}$ ]] || die "databases after restore: $(databases)"
# AC7: old session and old login code refused; nothing sent again.
[[ "$(https --output /dev/null --write-out '%{http_code}' --cookie "$work/a.jar" "$(url /api/me)")" == 401 ]] || die "old session still works"
otp_status="$(api_post --output /dev/null --write-out '%{http_code}' --data "{\"email\":\"$admin\",\"otp\":\"$old_otp\"}" "$(url /api/auth/sign-in/email-otp)")"
[[ "$otp_status" != 200 ]] || die "login code from before the restore still works"
sleep 20
[[ "$(mail_total)" == "$mails_before" ]] || die "emails sent again after the restore: $mails_before -> $(mail_total)"
# The owner signs in again by email and finds the workspace.
sign_in "$admin" "$work/a2.jar"
[[ "$(https --output /dev/null --write-out '%{http_code}' --cookie "$work/a2.jar" "$(url "/api/w/${workspaces[0]}/me")")" == 200 ]] || die "owner lost workspace A"
psql_install "select kind || '|' || outcome from platform.ops_run where kind = 'restore' order by finished_at desc limit 1" | grep -qx 'restore|ok' ||
  die "no restore row in ops_run"
dc logs --no-color --since "$mark" migrate api workers backup >>"$work/restore-output.log" 2>&1
pass "restored in $restore_seconds s: same rows as the backup, pre-restore backup has the later work, sessions and login codes revoked, no email sent again, owner signs in by email"

step "C14-S02 AC6: isolation checks on the restored database"
(
  cd "$root"
  KITBASE_INSTALL_DATABASE_URL="$(pg_url postgres "$(env_value POSTGRES_PASSWORD)")" \
    KITBASE_INSTALL_APP_DATABASE_URL="$(pg_url kitbase_app "$(env_value KITBASE_APP_DB_PASSWORD)")" \
    KITBASE_INSTALL_WORKSPACES="${workspaces[0]},${workspaces[1]}" \
    KITBASE_INSTALL_SNAPSHOTS="$snapshots" \
    pnpm exec vitest run --config tests/selfhost/vitest.config.ts
) || die "isolation checks after restore"
pass "install database checks on the restored data"

step "C14-S02 AC1, AC6: restore on a fresh server from a copy kept elsewhere"
mkdir "$work/offsite"
cp "$ref" "${ref%.dump}.json" "$work/offsite/"
kb down >/dev/null 2>&1
first_install="$install"
install="$work/kitbase-fresh"
mkdir "$install"
export COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME-fresh"
export COMPOSE_FILE="$install/compose.yaml:$install/compose.ci.yaml"
installs+=("$COMPOSE_PROJECT_NAME|$install")
cp "$here/compose.yaml" "$here/Caddyfile" "$here/kitbase.env.example" "$here/compose.ci.yaml" \
  "$first_install/Caddyfile.ci" "$first_install/release.json" "$install/"
cp -R "$first_install/smoke-tls" "$install/"
install -m 755 "$here/kitbase" "$here/kitbase-backup.sh" "$here/kitbase-restore.sh" "$install/"
kb init >/dev/null
for name in KITBASE_DOMAIN KITBASE_ADMIN_EMAIL SMTP_HOST SMTP_PORT SMTP_SECURITY SMTP_USER SMTP_PASSWORD MAIL_FROM_ADDRESS MAIL_FROM_NAME; do
  set_env "$name" "$(sed -n "s/^$name=//p" "$first_install/kitbase.env" | tail -n 1)"
done
[[ "$(env_value POSTGRES_PASSWORD)" != "$(sed -n 's/^POSTGRES_PASSWORD=//p' "$first_install/kitbase.env")" ]] || die "fresh server reuses secrets"
start=$SECONDS
printf '%s\n' "$confirm" | kb restore "$work/offsite/$(basename "$ref")" >"$work/restore-fresh.log" 2>&1 ||
  die "restore on a fresh server: $(cat "$work/restore-fresh.log")"
fresh_seconds=$((SECONDS - start))
cat "$work/restore-fresh.log" | tee -a "$work/restore-output.log"
grep -q 'This install has no data yet' "$work/restore-fresh.log" || die "fresh server not recognised"
! grep -q 'Data before the restore' "$work/restore-fresh.log" || die "pre-restore backup of an empty install"
[[ "$(databases)" == kitbase ]] || die "databases on the fresh server: $(databases)"
settled_counts >"$work/counts.fresh"
diff <(without_sessions "$work/counts.ref") <(without_sessions "$work/counts.fresh") || die "fresh server rows differ from the backup"
dc cp caddy:/data/caddy/pki/authorities/local/root.crt "$work/root.crt" >/dev/null
sign_in "$admin" "$work/fresh.jar"
[[ "$(https --output /dev/null --write-out '%{http_code}' --cookie "$work/fresh.jar" "$(url "/api/w/${workspaces[0]}/me")")" == 200 ]] || die "owner lost workspace A on the fresh server"
for path in members me; do
  status="$(https --output /dev/null --write-out '%{http_code}' --cookie "$work/fresh.jar" "$(url "/api/w/${workspaces[1]}/$path")")"
  [[ "$status" == 403 || "$status" == 404 ]] || die "A read B /$path on the fresh server: $status"
done
(
  cd "$root"
  KITBASE_ISOLATION_SERVER_URL="$(pg_url postgres "$(env_value POSTGRES_PASSWORD)" postgres)" \
    KITBASE_ISOLATION_APP_PASSWORD="$(env_value KITBASE_APP_DB_PASSWORD)" \
    KITBASE_ISOLATION_SYS_PASSWORD="$(env_value KITBASE_SYS_DB_PASSWORD)" \
    KITBASE_ISOLATION_BACKUP_PASSWORD="$(env_value KITBASE_BACKUP_DB_PASSWORD)" \
    pnpm exec vitest run tests/contract/tenant-isolation.test.ts
  KITBASE_INSTALL_DATABASE_URL="$(pg_url postgres "$(env_value POSTGRES_PASSWORD)")" \
    KITBASE_INSTALL_APP_DATABASE_URL="$(pg_url kitbase_app "$(env_value KITBASE_APP_DB_PASSWORD)")" \
    KITBASE_INSTALL_WORKSPACES="${workspaces[0]},${workspaces[1]}" \
    KITBASE_INSTALL_SNAPSHOTS="$snapshots" \
    pnpm exec vitest run --config tests/selfhost/vitest.config.ts
) || die "isolation checks on the fresh server"
dc logs --no-color migrate api workers backup >>"$work/restore-output.log" 2>&1
pass "fresh server (new secrets) restored in $fresh_seconds s: same rows, owner signs in by email, A cannot read B, C01-S09 suite and install checks pass"

step "C14-S02 AC8: no personal data or secret in restore output, logs or ops_run"
psql_install "select kind, outcome, coalesce(code, '-'), details from platform.ops_run where kind in ('restore', 'drill') order by finished_at" \
  >>"$work/restore-output.log"
for marker in "$probe_name" "$probe_mail" "$probe_phone" "smoke-a@kitbase.test" "smoke-b@kitbase.test" "Smoke a" "Smoke b" "Backup probe task" "After backup probe"; do
  ! grep -qiF -- "$marker" "$work/restore-output.log" || die "'$marker' appears in restore output, logs or ops_run"
done
! secrets_in "$work/restore-output.log" || die "a secret value of the fresh server was printed"
install="$first_install"
! secrets_in "$work/restore-output.log" || die "a secret value of the first server was printed"
install="$work/kitbase-fresh"
pass "file names, versions, counts and codes only"

# C14-S04: upgrade with one command (ADR-023 §1, §2, §4)
# ---------------------------------------------------------------------------
# The C14-S02 fresh server is the running install from here on. Its session
# lives in fresh.jar; point a.jar at it so the shared helpers (session_ok,
# command_a) work on this install too.
cp "$work/fresh.jar" "$work/a.jar"
# listing() reads $backups: the backups folder of the install being upgraded.
backups="$install/backups"
# C14-S05: the release a rollback goes back to, saved before KITBASE_VERSION
# is exported as the new one below.
old_version="$KITBASE_VERSION"
upgrade_dir="$work/upgrade"
mkdir -p "$upgrade_dir"
: >"$work/upgrade-output.log"
release_version() { json 'v.version' <"$1"; }
# #347: the next release adds a core migration (0998_smoke_middle) ahead of
# the module ones, so the row count of platform.kysely_migration changes by
# exactly that row on a successful upgrade.
migration_rows() { psql_install "select count(*) from platform.kysely_migration"; }
middle_migration_rows() { psql_install "select count(*) from platform.kysely_migration where name = '0998_smoke_middle'"; }
without_migrations() { grep -v '^platform\.kysely_migration=' "$1"; }

# One release bundle like infra/selfhost/build-release.sh builds (ADR-022 §1):
# the unpacked kitbase-<version>/ folder with release.json from `migrate list`,
# the install archive and its line in SHA256SUMS. The smoke image is already
# tagged kitbase:<version>, so there is no image archive to load.
pinned_image() { sed -n "s/^[[:space:]]*image: \($1:[^[:space:]]*\)$/\1/p" "$here/compose.yaml" | head -n 1; }
make_bundle() {
  local parent="$1" version="$2" min_from="$3" bundle listing image_id
  bundle="$parent/kitbase-$version"
  rm -rf "$bundle"
  mkdir -p "$bundle"
  cp "$here/compose.yaml" "$here/Caddyfile" "$here/kitbase.env.example" "$here/HUONG-DAN-CAI.md" \
    "$here/compose.ci.yaml" "$install/Caddyfile.ci" "$bundle/"
  cp -R "$install/smoke-tls" "$bundle/smoke-tls"
  install -m 755 "$here/kitbase" "$here/kitbase-backup.sh" "$here/kitbase-restore.sh" "$bundle/"
  listing="$(docker run --rm "kitbase:$version" migrate list)"
  image_id="$(docker image inspect --format '{{.Id}}' "kitbase:$version")"
  RELEASE_VERSION="$version" RELEASE_BUILD="$(git -C "$root" rev-parse HEAD)" \
  RELEASE_DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)" RELEASE_MIN_UPGRADE_FROM="$min_from" \
  RELEASE_KITBASE_IMAGE="kitbase:$version@$image_id" \
  RELEASE_POSTGRES_IMAGE="$(pinned_image postgres)" RELEASE_CADDY_IMAGE="$(pinned_image caddy)" \
  RELEASE_LISTING="$listing" \
  node -e '
const listing = JSON.parse(process.env.RELEASE_LISTING);
const release = {
  version: process.env.RELEASE_VERSION,
  build: process.env.RELEASE_BUILD,
  date: process.env.RELEASE_DATE,
  minUpgradeFrom: process.env.RELEASE_MIN_UPGRADE_FROM,
  image: {
    kitbase: process.env.RELEASE_KITBASE_IMAGE,
    postgres: process.env.RELEASE_POSTGRES_IMAGE,
    caddy: process.env.RELEASE_CADDY_IMAGE,
  },
  migrations: listing.migrations,
  modules: listing.modules,
  kits: listing.kits,
  config: [],
};
process.stdout.write(`${JSON.stringify(release, null, 2)}\n`);
' >"$bundle/release.json"
  tar -C "$parent" -czf "$parent/kitbase-$version-install.tar.gz" "kitbase-$version"
  (cd "$parent" && : >SHA256SUMS && for f in kitbase-*-install.tar.gz; do printf '%s  %s\n' "$(sha256_of "$f")" "$f" >>SHA256SUMS; done)
}
# The new package's ./kitbase, driven like `kb` on the running install. The
# probe URL replaces https://<domain>/ so Caddy's redirect on the loopback
# HTTP port answers without a public DNS name or certificate (ADR-023 §2).
up_kb() {
  local pkg="${up_kb_pkg:-$upgrade_dir/kitbase-$new_version}"
  KITBASE_UPGRADE_PROBE_URL="http://127.0.0.1:$SMOKE_HTTP_PORT/" \
  COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME" COMPOSE_FILE="$install/compose.yaml:$install/compose.ci.yaml" \
    "$pkg/kitbase" upgrade --dir "$install" "$@"
}

step "C14-S04: build the next release package $new_version"
# #347: a core migration numbered ahead of the module ones (1xxx).
mkdir -p "$upgrade_dir/middle-src"
printf "COMMENT ON TABLE platform.ops_run IS 'smoke: core migration ahead of module ones';\n" \
  >"$upgrade_dir/middle-src/0998_smoke_middle.sql"
printf 'FROM %s\nCOPY 0998_smoke_middle.sql /app/packages/platform/tenancy/migrations/sql/0998_smoke_middle.sql\n' "$image" \
  >"$upgrade_dir/middle-src/Dockerfile"
docker build --quiet -f "$upgrade_dir/middle-src/Dockerfile" -t "kitbase:$new_version" "$upgrade_dir/middle-src" >/dev/null
make_bundle "$upgrade_dir" "$new_version" "$KITBASE_VERSION"
[[ -f "$upgrade_dir/kitbase-$new_version-install.tar.gz" && -f "$upgrade_dir/SHA256SUMS" ]] ||
  die "release files for $new_version missing"
[[ "$(release_version "$upgrade_dir/kitbase-$new_version/release.json")" == "$new_version" ]] ||
  die "release.json of $new_version"
[[ "$(json 'v.migrations.includes("0998_smoke_middle")' <"$upgrade_dir/kitbase-$new_version/release.json")" == true ]] ||
  die "release.json of $new_version lacks 0998_smoke_middle"
pass "kitbase:$new_version built with 0998_smoke_middle; bundle, release.json, archive and SHA256SUMS ready"

step "C14 #350: two upgrade logs in the same second never overwrite each other"
log_test="$work/upgrade-log-names"
mkdir -p "$log_test/reports"
printf 'keep\n' >"$log_test/reports/upgrade-20260101T000000Z.log"
chmod 600 "$log_test/reports/upgrade-20260101T000000Z.log"
log_names="$(bash -c '
  script="$1"
  dir="$2"
  source "$script" help >/dev/null
  INSTALL="$dir"
  UP_OLD="0.0.0-smoke"
  UP_NEW="0.0.1-smoke"
  UP_STARTED_ISO="2026-01-01T00:00:00Z"
  date() { printf "20260101T000000Z"; }
  upgrade_log_open
  printf "%s\n" "$UPGRADE_LOG"
  upgrade_log_open
  printf "%s\n" "$UPGRADE_LOG"
' _ "$here/kitbase" "$log_test")"
log_first="$(printf '%s\n' "$log_names" | sed -n 1p)"
log_second="$(printf '%s\n' "$log_names" | sed -n 2p)"
[[ "$log_first" == "$log_test/reports/upgrade-20260101T000000Z-2.log" ]] || die "first log name: $log_first"
[[ "$log_second" == "$log_test/reports/upgrade-20260101T000000Z-3.log" ]] || die "second log name: $log_second"
[[ "$(cat "$log_test/reports/upgrade-20260101T000000Z.log")" == keep ]] || die "existing log overwritten"
grep -q '^version_from=0.0.0-smoke$' "$log_first" || die "log content: $(cat "$log_first")"
[[ "$(mode_of "$log_first")" == 600 && "$(mode_of "$log_second")" == 600 ]] || die "log modes"
[[ "$(mode_of "$log_test/reports")" == 700 ]] || die "reports mode"
pass "same second -> -2 and -3 log files, existing log kept, folder 700, files 600"

step "C14-S04 AC1: --check prints the plan and changes nothing"
settled_counts >"$work/counts.up.check.before"
backups_before_check="$(listing)"
if ! up_kb --check </dev/null >"$work/up-check.log" 2>&1; then
  cat "$work/up-check.log" >>"$work/upgrade-output.log"
  die "upgrade --check failed: $(tail -n 10 "$work/up-check.log")"
fi
cat "$work/up-check.log" >>"$work/upgrade-output.log"
grep -qF "Upgrade Kitbase $KITBASE_VERSION → $new_version" "$work/up-check.log" ||
  die "plan does not show $KITBASE_VERSION → $new_version: $(cat "$work/up-check.log")"
grep -qF "migrate the database (1 migration(s))" "$work/up-check.log" ||
  die "plan does not show the one pending migration: $(tail -n 20 "$work/up-check.log")"
settled_counts >"$work/counts.up.check.after"
diff "$work/counts.up.check.before" "$work/counts.up.check.after" || die "data changed by --check"
[[ "$(listing)" == "$backups_before_check" ]] || die "--check created backup files"
[[ "$(release_version "$install/release.json")" == "$KITBASE_VERSION" ]] || die "--check changed release.json"
pass "--check shows $KITBASE_VERSION → $new_version, same rows, no pre-upgrade file, release.json kept"

step "C14 #350: differing migration names with the same count -> upgrade.version_mismatch"
cp "$install/release.json" "$work/install-release.names.saved"
node -e '
const fs = require("fs");
const installed = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const bundle = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
installed.migrations = bundle.migrations.filter((m) => m !== "0998_smoke_middle");
installed.migrations[0] = "zzz_not_the_same_migration.sql";
fs.writeFileSync(process.argv[1], JSON.stringify(installed, null, 2) + "\n");
' "$install/release.json" "$upgrade_dir/kitbase-$new_version/release.json"
settled_counts >"$work/counts.up.mismatch.before"
if up_kb --check </dev/null >"$work/up-mismatch.log" 2>&1; then
  cp "$work/install-release.names.saved" "$install/release.json"
  cat "$work/up-mismatch.log" >>"$work/upgrade-output.log"
  die "upgrade accepted a migration list with different names"
fi
cp "$work/install-release.names.saved" "$install/release.json"
cat "$work/up-mismatch.log" >>"$work/upgrade-output.log"
grep -q '^kitbase: upgrade.version_mismatch: .*migration list' "$work/up-mismatch.log" ||
  die "version_mismatch not reported: $(cat "$work/up-mismatch.log")"
settled_counts >"$work/counts.up.mismatch.after"
diff "$work/counts.up.mismatch.before" "$work/counts.up.mismatch.after" || die "data changed by a mismatched list"
[[ "$(listing)" == "$backups_before_check" ]] || die "a mismatched list created backup files"
[[ "$(release_version "$install/release.json")" == "$KITBASE_VERSION" ]] || die "release.json changed with a mismatched list"
pass "same count, different names -> upgrade.version_mismatch, nothing changed"

step "C14-S04 AC1: not confirmed, nothing changed"
if printf 'wrong.example.test\n' | up_kb >"$work/up-decline.log" 2>&1; then
  cat "$work/up-decline.log" >>"$work/upgrade-output.log"
  die "upgrade ran with a wrong domain"
fi
cat "$work/up-decline.log" >>"$work/upgrade-output.log"
grep -q '^kitbase: upgrade.not_confirmed: not confirmed, nothing was changed$' "$work/up-decline.log" ||
  die "not refused: $(cat "$work/up-decline.log")"
for service in api workers backup caddy; do
  [[ "$(docker inspect --format '{{.State.Status}}' "$(container "$service")")" == running ]] ||
    die "$service stopped without confirmation"
done
[[ "$(listing)" == "$backups_before_check" ]] || die "files created without confirmation"
[[ "$(release_version "$install/release.json")" == "$KITBASE_VERSION" ]] || die "release.json changed without confirmation"
pass "wrong domain -> upgrade.not_confirmed, services running, nothing changed"

step "C14-S04 AC7: wrong checksum refused"
tarfile="$upgrade_dir/kitbase-$new_version-install.tar.gz"
cp "$tarfile" "$work/up-tar.bak"
printf 'x' >>"$tarfile"
if up_kb --check </dev/null >"$work/up-checksum.log" 2>&1; then
  cp "$work/up-tar.bak" "$tarfile"
  cat "$work/up-checksum.log" >>"$work/upgrade-output.log"
  die "upgrade accepted a changed archive"
fi
cp "$work/up-tar.bak" "$tarfile"
cat "$work/up-checksum.log" >>"$work/upgrade-output.log"
grep -q "^kitbase: upgrade.checksum_mismatch: kitbase-$new_version-install.tar.gz" "$work/up-checksum.log" ||
  die "checksum mismatch not reported: $(cat "$work/up-checksum.log")"
grep -q 'nothing was changed' "$work/up-checksum.log" || die "no nothing-was-changed line"
[[ "$(listing)" == "$backups_before_check" ]] || die "files created after a checksum refusal"
pass "a changed archive -> upgrade.checksum_mismatch, nothing changed"

step "C14-S04 AC6: too old refused before anything"
too_old="$work/upgrade-too-old"
mkdir -p "$too_old"
cp -R "$upgrade_dir/kitbase-$new_version" "$too_old/"
node -e 'const fs=require("fs"),p=process.argv[1];const r=JSON.parse(fs.readFileSync(p,"utf8"));r.minUpgradeFrom="0.0.1-smoke";fs.writeFileSync(p,JSON.stringify(r,null,2)+"\n")' \
  "$too_old/kitbase-$new_version/release.json"
if printf '%s\n' "$confirm" | up_kb_pkg="$too_old/kitbase-$new_version" up_kb >"$work/up-too-old.log" 2>&1; then
  cat "$work/up-too-old.log" >>"$work/upgrade-output.log"
  die "upgrade from a too old version succeeded"
fi
cat "$work/up-too-old.log" >>"$work/upgrade-output.log"
grep -q '^kitbase: upgrade.too_old: upgrade to Kitbase 0.0.1-smoke first' "$work/up-too-old.log" ||
  die "intermediate version not named: $(cat "$work/up-too-old.log")"
[[ "$(listing)" == "$backups_before_check" ]] || die "a too-old attempt created a backup"
pass "minUpgradeFrom=0.0.1-smoke -> upgrade.too_old naming the release needed first"

step "C14-S04 AC7: older package refused"
cp "$install/release.json" "$work/install-release.saved"
node -e 'const fs=require("fs"),p=process.argv[1];const r=JSON.parse(fs.readFileSync(p,"utf8"));r.version="0.0.2-smoke";fs.writeFileSync(p,JSON.stringify(r,null,2)+"\n")' "$install/release.json"
if printf '%s\n' "$confirm" | up_kb >"$work/up-downgrade.log" 2>&1; then
  cp "$work/install-release.saved" "$install/release.json"
  cat "$work/up-downgrade.log" >>"$work/upgrade-output.log"
  die "older package was accepted"
fi
cp "$work/install-release.saved" "$install/release.json"
cat "$work/up-downgrade.log" >>"$work/upgrade-output.log"
grep -q '^kitbase: upgrade.downgrade: Kitbase 0.0.2-smoke is newer than this package (0.0.1-smoke)' "$work/up-downgrade.log" ||
  die "downgrade not refused: $(cat "$work/up-downgrade.log")"
[[ "$(release_version "$install/release.json")" == "$KITBASE_VERSION" ]] || die "release.json not restored"
[[ "$(listing)" == "$backups_before_check" ]] || die "downgrade attempt created a backup"
pass "installed 0.0.2-smoke refuses the 0.0.1-smoke package -> upgrade.downgrade, release.json restored"

step "ADR-023 §2: data newer refused"
psql_install "insert into platform.kysely_migration (name, timestamp) values ('9999_from_the_future', now())" >/dev/null
if up_kb --check </dev/null >"$work/up-newer.log" 2>&1; then
  psql_install "delete from platform.kysely_migration where name = '9999_from_the_future'" >/dev/null
  cat "$work/up-newer.log" >>"$work/upgrade-output.log"
  die "a newer database was accepted"
fi
psql_install "delete from platform.kysely_migration where name = '9999_from_the_future'" >/dev/null
cat "$work/up-newer.log" >>"$work/upgrade-output.log"
grep -q '^kitbase: upgrade.data_newer: ' "$work/up-newer.log" || die "data_newer not reported: $(cat "$work/up-newer.log")"
[[ "$(listing)" == "$backups_before_check" ]] || die "data-newer attempt created a backup"
pass "a migration from the future -> upgrade.data_newer, the row removed again"

step "C14-S04 AC5: a migration failing after the stop rolls back"
mkdir -p "$upgrade_dir/fail-src"
# #347: 0999 fails inside the same transaction as the pending 0998 above.
printf 'select 1/0;\n' >"$upgrade_dir/fail-src/0999_smoke_fail.sql"
printf 'FROM %s\nCOPY 0999_smoke_fail.sql /app/packages/platform/tenancy/migrations/sql/0999_smoke_fail.sql\n' "kitbase:$new_version" \
  >"$upgrade_dir/fail-src/Dockerfile"
docker build --quiet -f "$upgrade_dir/fail-src/Dockerfile" -t kitbase:0.0.9-smoke "$upgrade_dir/fail-src" >/dev/null
make_bundle "$upgrade_dir" 0.0.9-smoke "$KITBASE_VERSION"
[[ "$(release_version "$upgrade_dir/kitbase-0.0.9-smoke/release.json")" == 0.0.9-smoke ]] || die "0.0.9 release.json"
backups_before_fail="$(listing)"
settled_counts >"$work/counts.up.fail.before"
if printf '%s\n' "$confirm" | up_kb_pkg="$upgrade_dir/kitbase-0.0.9-smoke" up_kb >"$work/up-fail.log" 2>&1; then
  cat "$work/up-fail.log" >>"$work/upgrade-output.log"
  die "upgrade with a failing migration succeeded"
fi
cat "$work/up-fail.log" >>"$work/upgrade-output.log"
grep -q '^kitbase: upgrade.migrate_failed: ' "$work/up-fail.log" || die "migrate failure not reported: $(tail -n 10 "$work/up-fail.log")"
grep -qF "Kitbase $KITBASE_VERSION is running again on the data from before the upgrade" "$work/up-fail.log" ||
  die "old release not put back: $(tail -n 10 "$work/up-fail.log")"
for service in api workers backup caddy; do
  [[ "$(docker inspect --format '{{.State.Status}}' "$(container "$service")")" == running ]] ||
    die "$service not running after the rolled-back upgrade"
done
[[ "$(release_version "$install/release.json")" == "$KITBASE_VERSION" ]] || die "release.json changed by the rolled-back upgrade"
settled_counts >"$work/counts.up.fail.after"
diff "$work/counts.up.fail.before" "$work/counts.up.fail.after" || die "data changed after the rolled-back upgrade"
[[ "$(middle_migration_rows)" == 0 ]] || die "0998_smoke_middle stayed applied after the rolled-back upgrade"
session_ok || die "session lost after the rolled-back upgrade"
[[ "$(databases)" =~ ^kitbase,kitbase_failed_[0-9]{8}_[0-9]{6}$ ]] || die "databases after the rolled-back upgrade: $(databases)"
failed_ops="$(psql_install "select kind || '|' || outcome || '|' || coalesce(code, '-') from platform.ops_run where kind = 'upgrade' order by finished_at desc, id desc limit 1")"
[[ "$failed_ops" == 'upgrade|rolled_back|upgrade.migrate_failed' ]] || die "ops_run after rollback: $failed_ops"
backups_after_fail="$(listing)"
new_fail_files="$(comm -13 <(printf '%s\n' "$backups_before_fail") <(printf '%s\n' "$backups_after_fail"))"
[[ "$(wc -l <<<"$new_fail_files" | tr -d ' ')" == 2 && "$(grep -c -- '-pre-upgrade' <<<"$new_fail_files")" == 2 ]] ||
  die "expected one new pre-upgrade backup: $new_fail_files"
pass "migrate failed after the stop, rolled back to $KITBASE_VERSION: services, data, session and ops_run checked"

step "C14-S04 AC2, AC3: upgrade to the next release"
settled_counts >"$work/counts.up.before"
migrations_before="$(migration_rows)"
start=$SECONDS
printf '%s\n' "$confirm" | up_kb >"$work/up-ok.log" 2>&1 || die "upgrade to $new_version: $(tail -n 20 "$work/up-ok.log")"
upgrade_seconds=$((SECONDS - start))
cat "$work/up-ok.log" >>"$work/upgrade-output.log"
steps="$(grep -oE '^step [0-9]+ [a-z-]+' "$work/up-ok.log" | tr '\n' ' ')"
[[ "$steps" == "step 2 prepare step 3 stop step 4 backup step 5 copy-database step 6 replace-files step 7 migrate step 8 start step 9 open step 10 cleanup " ]] ||
  die "upgrade step order: $steps"
[[ "$(grep -c '^step .* ok$' "$work/up-ok.log")" == 9 ]] || die "a step was not ok: $(grep '^step ' "$work/up-ok.log")"
grep -qF "downtime: Kitbase $KITBASE_VERSION → $new_version." "$work/up-ok.log" || die "upgrade summary: $(tail -n 5 "$work/up-ok.log")"
[[ "$(release_version "$install/release.json")" == "$new_version" ]] || die "release.json is not $new_version"
for f in compose.yaml Caddyfile kitbase kitbase-backup.sh kitbase-restore.sh release.json kitbase.env.example; do
  [[ -f "$install/previous/$KITBASE_VERSION/$f" ]] || die "previous/$KITBASE_VERSION/$f missing"
done
[[ "$(release_version "$install/previous/$KITBASE_VERSION/release.json")" == "$KITBASE_VERSION" ]] ||
  die "previous release.json is not $KITBASE_VERSION"
settled_counts >"$work/counts.up.after"
diff <(without_migrations "$work/counts.up.before") <(without_migrations "$work/counts.up.after") ||
  die "data changed by the upgrade"
migrations_after="$(migration_rows)"
[[ "$migrations_after" == "$((migrations_before + 1))" ]] ||
  die "platform.kysely_migration rows after the upgrade: $migrations_before -> $migrations_after"
[[ "$(middle_migration_rows)" == 1 ]] || die "0998_smoke_middle not applied by the upgrade"
session_ok || die "session lost after the upgrade"
[[ "$(command_a contacts.create_contact '{"name":"Upgrade probe"}' "$work/up-contact.json")" == 200 ]] ||
  die "contact after the upgrade: $(cat "$work/up-contact.json")"
[[ "$(databases)" == kitbase ]] || die "databases after the upgrade: $(databases)"
ok_ops="$(psql_install "select kind || '|' || outcome || '|' || coalesce(code, '-') from platform.ops_run where kind = 'upgrade' order by finished_at desc, id desc limit 1")"
[[ "$ok_ops" == 'upgrade|ok|-' ]] || die "ops_run after the upgrade: $ok_ops"
for lf in "$install"/reports/upgrade-*.log; do
  [[ -f "$lf" && "$(mode_of "$lf")" == 600 ]] || die "upgrade log mode: $lf"
done
[[ -d "$install/reports" && "$(mode_of "$install/reports")" == 700 ]] || die "reports folder mode"
pre_backup="$(sed -n 's/^  Backup before the upgrade: //p' "$work/up-ok.log")"
[[ "$pre_backup" == "$install/backups/"*"-pre-upgrade"*".dump" && -f "$pre_backup" ]] || die "pre-upgrade backup: '$pre_backup'"
up_log="$(sed -n 's/^  Upgrade log: //p' "$work/up-ok.log")"
[[ -f "$up_log" ]] || die "upgrade log: '$up_log'"
# AC8 (saving while stopped) rests on existing behaviour (admin.save_error,
# C03 idempotency); the upgrade only reuses /api/w/.../commands afterwards.
export KITBASE_VERSION="$new_version"
pass "upgraded to $new_version in $upgrade_seconds s: steps in order, data and session kept, contact saved, previous/ and reports/ in place"

step "C14-S04 AC9: running it again changes nothing"
backups_before_again="$(listing)"
if ! again_out="$(up_kb </dev/null 2>&1)"; then
  printf '%s\n' "$again_out" >>"$work/upgrade-output.log"
  die "running the upgrade again failed: $again_out"
fi
printf '%s\n' "$again_out" >>"$work/upgrade-output.log"
grep -qF "Kitbase is already at version $new_version: nothing to do." <<<"$again_out" ||
  die "already-at-version message: $again_out"
[[ "$(listing)" == "$backups_before_again" ]] || die "running the upgrade again created backups"
[[ "$(release_version "$install/release.json")" == "$new_version" ]] || die "release.json changed on the second run"
pass "same version -> already at version, exit 0, no new backup"

step "C14-S04 AC10: no personal data or secret in upgrade output, log or ops_run"
psql_install "select kind, outcome, coalesce(code, '-'), details from platform.ops_run where kind = 'upgrade' order by finished_at" \
  >>"$work/upgrade-output.log"
cat "$install"/reports/upgrade-*.log >>"$work/upgrade-output.log"
for marker in "$probe_name" "$probe_mail" "$probe_phone" "smoke-a@kitbase.test" "smoke-b@kitbase.test" "Smoke a" "Smoke b" "Backup probe task" "After backup probe"; do
  ! grep -qiF -- "$marker" "$work/upgrade-output.log" || die "'$marker' appears in upgrade output, logs or ops_run"
done
! secrets_in "$work/upgrade-output.log" || die "a secret value was printed by an upgrade"
pass "versions, step names, times and codes only; no personal data, no secret"

# ---------------------------------------------------------------------------
# C14-S05: go back to the release before the upgrade, and clean up (ADR-023 §2)
# ---------------------------------------------------------------------------
: >"$work/rollback-output.log"
rb_listing_before="$(listing)"
settled_counts >"$work/counts.rb.start"
rb_backup="$(sed -n 's/^backup=//p' "$install/previous/upgrade.record" | head -n 1)"
[[ -n "$rb_backup" && -f "$backups/$rb_backup" && -f "$backups/${rb_backup%.dump}.json" ]] ||
  die "upgrade.record backup: '$rb_backup'"
rb_vn="$(vn_of "$(json 'v.created_at' <"$backups/${rb_backup%.dump}.json")")"
rb_intact() {
  local service
  for service in api workers backup caddy; do
    [[ "$(docker inspect --format '{{.State.Status}}' "$(container "$service")")" == running ]] ||
      die "$service stopped: $1"
  done
  [[ "$(release_version "$install/release.json")" == "$new_version" ]] || die "release.json changed: $1"
  [[ "$(listing)" == "$rb_listing_before" ]] || die "backup files changed: $1"
}

step "C14-S05 AC3: a missing pre-upgrade backup or previous release is refused before anything"
mv "$backups/$rb_backup" "$work/rb-backup.hold"
if printf '%s\n' "$confirm" | "$install/kitbase" rollback >"$work/rb-missing-backup.log" 2>&1; then
  mv "$work/rb-backup.hold" "$backups/$rb_backup"
  cat "$work/rb-missing-backup.log" >>"$work/rollback-output.log"
  die "rollback ran without the pre-upgrade backup"
fi
mv "$work/rb-backup.hold" "$backups/$rb_backup"
cat "$work/rb-missing-backup.log" >>"$work/rollback-output.log"
grep -q '^kitbase: rollback.missing_backup: ' "$work/rb-missing-backup.log" ||
  die "missing backup not reported: $(cat "$work/rb-missing-backup.log")"
grep -q 'nothing was changed' "$work/rb-missing-backup.log" || die "missing backup: no nothing-was-changed line"
rb_intact "without the pre-upgrade backup"

mv "$install/previous/$old_version/compose.yaml" "$work/rb-compose.hold"
if printf '%s\n' "$confirm" | "$install/kitbase" rollback >"$work/rb-missing-previous.log" 2>&1; then
  mv "$work/rb-compose.hold" "$install/previous/$old_version/compose.yaml"
  cat "$work/rb-missing-previous.log" >>"$work/rollback-output.log"
  die "rollback ran without previous/$old_version/compose.yaml"
fi
mv "$work/rb-compose.hold" "$install/previous/$old_version/compose.yaml"
cat "$work/rb-missing-previous.log" >>"$work/rollback-output.log"
grep -q '^kitbase: rollback.missing_previous: ' "$work/rb-missing-previous.log" ||
  die "missing previous release not reported: $(cat "$work/rb-missing-previous.log")"
grep -q "previous/$old_version/compose.yaml is missing" "$work/rb-missing-previous.log" ||
  die "missing previous file not named: $(cat "$work/rb-missing-previous.log")"
rb_intact "without previous/$old_version/compose.yaml"
settled_counts >"$work/counts.rb.check"
diff "$work/counts.rb.start" "$work/counts.rb.check" || die "data changed by refused rollbacks"
pass "missing backup -> rollback.missing_backup; missing previous file -> rollback.missing_previous; services, release.json, backups and data untouched"

step "C14-S05 AC2: a wrong domain is refused and every change after the upgrade named as lost"
if printf 'wrong.example.test\n' | "$install/kitbase" rollback >"$work/rb-decline.log" 2>&1; then
  cat "$work/rb-decline.log" >>"$work/rollback-output.log"
  die "rollback ran with a wrong domain"
fi
cat "$work/rb-decline.log" >>"$work/rollback-output.log"
grep -q '^kitbase: rollback.not_confirmed: not confirmed, nothing was changed$' "$work/rb-decline.log" ||
  die "not refused: $(cat "$work/rb-decline.log")"
grep -qF "Time:    $rb_vn (Vietnam time)" "$work/rb-decline.log" || die "backup time $rb_vn not shown"
grep -qF "Every change made after $rb_vn in every workspace is LOST" "$work/rb-decline.log" ||
  die "lost warning not shown: $(cat "$work/rb-decline.log")"
if compgen -G "$install/reports/rollback-*.log" >/dev/null; then
  die "a refused rollback wrote a log: $(ls "$install"/reports/rollback-*.log)"
fi
rb_intact "without confirmation"
settled_counts >"$work/counts.rb.check"
diff "$work/counts.rb.start" "$work/counts.rb.check" || die "data changed without confirmation"
session_ok || die "session lost without confirmation"
pass "wrong domain -> rollback.not_confirmed, time $rb_vn and the LOST warning shown, nothing changed"

step "C14-S05 AC1, AC4: rollback to $old_version and use Kitbase again"
start=$SECONDS
printf '%s\n' "$confirm" | "$install/kitbase" rollback >"$work/rb-ok.log" 2>&1 ||
  die "rollback to $old_version: $(tail -n 20 "$work/rb-ok.log")"
rollback_seconds=$((SECONDS - start))
cat "$work/rb-ok.log" >>"$work/rollback-output.log"
steps="$(grep -oE '^step [0-9]+ [a-z-]+' "$work/rb-ok.log" | tr '\n' ' ')"
[[ "$steps" == "step 1 prepare step 2 stop step 3 backup step 4 restore step 5 switch step 6 replace-files step 7 start step 8 record " ]] ||
  die "rollback step order: $steps"
rb_logs=("$install"/reports/rollback-*.log)
rb_log="${rb_logs[0]}"
[[ -f "$rb_log" ]] || die "no rollback log in $install/reports"
[[ "$(grep -c '^step ' "$rb_log")" == 8 && "$(grep -c '^step .* ok$' "$rb_log")" == 8 ]] ||
  die "not every rollback step was ok: $(grep '^step ' "$rb_log")"
grep -qE "^Rollback finished in [0-9]+ s: Kitbase $new_version → $old_version\.$" "$work/rb-ok.log" ||
  die "rollback summary: $(tail -n 5 "$work/rb-ok.log")"
[[ "$(release_version "$install/release.json")" == "$old_version" ]] || die "release.json is not $old_version"
[[ ! -e "$install/previous" ]] || die "previous/ not removed after the rollback"
if compgen -G "$install/*.rollback-new" >/dev/null; then
  die "rollback-new files left: $(ls "$install"/*.rollback-new)"
fi
[[ "$(databases)" =~ ^kitbase,kitbase_before_restore_[0-9]{8}_[0-9]{6}$ ]] || die "databases after the rollback: $(databases)"
export KITBASE_VERSION="$old_version"
settled_counts >"$work/counts.rb.after"
diff <(without_sessions "$work/counts.up.before") <(without_sessions "$work/counts.rb.after") ||
  die "rows after the rollback differ from the pre-upgrade backup"
[[ "$(middle_migration_rows)" == 0 ]] || die "0998_smoke_middle still applied after the rollback"
[[ "$(psql_install "select count(*) from contacts.contact where name = 'Upgrade probe'")" == 0 ]] ||
  die "the contact made after the upgrade survived the rollback"
[[ "$(https --output /dev/null --write-out '%{http_code}' --cookie "$work/a.jar" "$(url /api/me)")" == 401 ]] ||
  die "old session still works after the rollback"
sign_in "$admin" "$work/rb-a.jar"
cp "$work/rb-a.jar" "$work/a.jar"
session_ok || die "owner cannot sign in after the rollback"
[[ "$(command_a contacts.create_contact '{"name":"Rollback probe"}' "$work/rb-contact.json")" == 200 ]] ||
  die "contact after the rollback: $(cat "$work/rb-contact.json")"
[[ "$(command_a tasks.create_task '{"title":"Rollback probe task"}' "$work/rb-task.json")" == 200 ]] ||
  die "task after the rollback: $(cat "$work/rb-task.json")"
rb_task="$(json 'v.outputs?.[0]?.taskId ?? ""' <"$work/rb-task.json")"
[[ "$rb_task" =~ ^[0-9a-f-]{36}$ ]] || die "task id after the rollback: '$rb_task'"
[[ "$(command_a tasks.update_task "{\"taskId\":\"$rb_task\",\"title\":\"Rollback probe task edited\"}" "$work/rb-task-edit.json")" == 200 ]] ||
  die "edit task after the rollback: $(cat "$work/rb-task-edit.json")"
for path in members me; do
  status="$(https --output /dev/null --write-out '%{http_code}' --cookie "$work/a.jar" "$(url "/api/w/${workspaces[1]}/$path")")"
  [[ "$status" == 403 || "$status" == 404 ]] || die "A read B /$path after the rollback: $status"
done
rb_ok_ops="$(psql_install "select kind || '|' || outcome || '|' || coalesce(code, '-') from platform.ops_run where kind = 'rollback' order by finished_at desc, id desc limit 1")"
[[ "$rb_ok_ops" == 'rollback|ok|-' ]] || die "ops_run after the rollback: $rb_ok_ops"
for lf in "${rb_logs[@]}"; do
  [[ "$(mode_of "$lf")" == 600 ]] || die "rollback log mode: $lf"
  grep -q "^version_from=$new_version$" "$lf" || die "version_from missing in $lf"
  grep -q "^version_to=$old_version$" "$lf" || die "version_to missing in $lf"
  grep -q '^result=ok$' "$lf" || die "result=ok missing in $lf"
done
pass "rolled back in $rollback_seconds s to $old_version: 8 steps ok, data as before the upgrade, old session refused, owner signs in, contact and task work, isolation kept"

step "C14-S05 AC3: a second rollback has no previous release and changes nothing"
rb_listing_after="$(listing)"
settled_counts >"$work/counts.rb.after-first"
if printf '%s\n' "$confirm" | "$install/kitbase" rollback >"$work/rb-again.log" 2>&1; then
  cat "$work/rb-again.log" >>"$work/rollback-output.log"
  die "rollback ran again with no previous release"
fi
cat "$work/rb-again.log" >>"$work/rollback-output.log"
grep -q '^kitbase: rollback.missing_previous: ' "$work/rb-again.log" ||
  die "no-previous rollback not refused: $(cat "$work/rb-again.log")"
grep -q 'nothing was changed' "$work/rb-again.log" || die "second rollback: no nothing-was-changed line"
for service in api workers backup caddy; do
  [[ "$(docker inspect --format '{{.State.Status}}' "$(container "$service")")" == running ]] ||
    die "$service stopped after the second rollback attempt"
done
[[ "$(release_version "$install/release.json")" == "$old_version" ]] || die "release.json changed by the second rollback"
[[ "$(listing)" == "$rb_listing_after" ]] || die "backup files changed by the second rollback"
settled_counts >"$work/counts.rb.after-second"
diff "$work/counts.rb.after-first" "$work/counts.rb.after-second" || die "data changed by the second rollback"
pass "second rollback -> rollback.missing_previous, services, data, files and release.json unchanged"

step "C14-S05 AC5: upgrade to $new_version again after the rollback"
settled_counts >"$work/counts.up.again.before"
migrations_before="$(migration_rows)"
printf '%s\n' "$confirm" | up_kb >"$work/up-again.log" 2>&1 || die "upgrade after the rollback: $(tail -n 20 "$work/up-again.log")"
grep -qF "downtime: Kitbase $old_version → $new_version." "$work/up-again.log" ||
  die "second upgrade summary: $(tail -n 5 "$work/up-again.log")"
[[ "$(release_version "$install/release.json")" == "$new_version" ]] || die "release.json is not $new_version after the second upgrade"
[[ -f "$install/previous/$old_version/compose.yaml" ]] || die "previous/$old_version missing after the second upgrade"
settled_counts >"$work/counts.up.again.after"
diff <(without_migrations "$work/counts.up.again.before") <(without_migrations "$work/counts.up.again.after") ||
  die "data changed by the second upgrade"
migrations_after="$(migration_rows)"
[[ "$migrations_after" == "$((migrations_before + 1))" ]] ||
  die "platform.kysely_migration rows after the second upgrade: $migrations_before -> $migrations_after"
[[ "$(middle_migration_rows)" == 1 ]] || die "0998_smoke_middle not applied by the second upgrade"
session_ok || die "session lost after the second upgrade"
export KITBASE_VERSION="$new_version"
pass "upgraded to $new_version again: same rows, session kept, previous/ back"

step "C14-S05 cleanup: refuses on a wrong domain, then removes leftovers and keeps the pre-upgrade backup"
[[ "$(databases)" =~ ^kitbase,kitbase_before_restore_[0-9]{8}_[0-9]{6}$ ]] || die "databases before cleanup: $(databases)"
kind_files() {
  local kind="$1" f
  for f in "$backups"/kitbase-*.json; do
    [[ -f "$f" ]] || continue
    if [[ "$(json 'v.kind' <"$f")" == "$kind" ]]; then printf '%s\n' "${f##*/}"; fi
  done
}
count_files() { if [[ -z "$1" ]]; then printf '0'; else grep -c . <<<"$1"; fi; }
pre_up_before="$(kind_files pre-upgrade)"
pre_restore_before="$(kind_files pre-restore)"
rb_protect="$(sed -n 's/^backup=//p' "$install/previous/upgrade.record" | head -n 1)"
[[ -n "$rb_protect" && -f "$backups/$rb_protect" ]] || die "upgrade.record backup before cleanup: '$rb_protect'"
dbs_before_cleanup="$(databases)"
listing_before_cleanup="$(listing)"
if printf 'wrong.example.test\n' | "$install/kitbase" cleanup >"$work/cleanup-decline.log" 2>&1; then
  cat "$work/cleanup-decline.log" >>"$work/rollback-output.log"
  die "cleanup ran with a wrong domain or had nothing to clean: $(cat "$work/cleanup-decline.log")"
fi
cat "$work/cleanup-decline.log" >>"$work/rollback-output.log"
grep -q '^kitbase: cleanup.not_confirmed: not confirmed, nothing was changed$' "$work/cleanup-decline.log" ||
  die "cleanup not refused: $(cat "$work/cleanup-decline.log")"
[[ "$(databases)" == "$dbs_before_cleanup" ]] || die "cleanup dropped databases without confirmation: $(databases)"
[[ "$(listing)" == "$listing_before_cleanup" ]] || die "cleanup removed backups without confirmation"
printf '%s\n' "$confirm" | "$install/kitbase" cleanup >"$work/cleanup.log" 2>&1 ||
  die "cleanup: $(cat "$work/cleanup.log")"
cat "$work/cleanup.log" >>"$work/rollback-output.log"
grep -qE '^  database: kitbase_before_restore_[0-9]{8}_[0-9]{6}$' "$work/cleanup.log" ||
  die "cleanup did not list the before_restore database: $(cat "$work/cleanup.log")"
[[ "$(databases)" == kitbase ]] || die "databases after cleanup: $(databases)"
[[ -f "$backups/$rb_protect" ]] || die "cleanup removed the pre-upgrade backup named by upgrade.record: $rb_protect"
pre_up_after="$(kind_files pre-upgrade)"
pre_restore_after="$(kind_files pre-restore)"
if [[ "$(count_files "$pre_up_before")" -ge 2 ]]; then
  [[ "$(count_files "$pre_up_after")" -ge 2 ]] || die "fewer than 2 pre-upgrade backups left: $pre_up_after"
fi
if [[ "$(count_files "$pre_restore_before")" -ge 2 ]]; then
  [[ "$(count_files "$pre_restore_after")" -ge 2 ]] || die "fewer than 2 pre-restore backups left: $pre_restore_after"
fi
cl_ops="$(psql_install "select kind || '|' || outcome || '|' || coalesce(code, '-') from platform.ops_run where kind = 'cleanup' order by finished_at desc, id desc limit 1")"
[[ "$cl_ops" == 'cleanup|ok|-' ]] || die "ops_run after cleanup: $cl_ops"
"$install/kitbase" cleanup >"$work/cleanup-again.log" 2>&1 || die "second cleanup: $(cat "$work/cleanup-again.log")"
cat "$work/cleanup-again.log" >>"$work/rollback-output.log"
grep -qx 'Nothing to clean up.' "$work/cleanup-again.log" || die "second cleanup: $(cat "$work/cleanup-again.log")"
pass "wrong domain -> cleanup.not_confirmed; cleanup dropped the leftover database, kept the protected pre-upgrade backup and two per pre-* kind; second run says nothing to clean"

step "C14-S05 AC6: no personal data or secret in rollback output, log or ops_run"
psql_install "select kind, outcome, coalesce(code, '-'), details from platform.ops_run where kind in ('rollback', 'cleanup') order by finished_at" \
  >>"$work/rollback-output.log"
cat "$install"/reports/rollback-*.log >>"$work/rollback-output.log"
grep -q "^version_from=$new_version$" "$work/rollback-output.log" || die "no version_from in rollback output"
grep -q "^version_to=$old_version$" "$work/rollback-output.log" || die "no version_to in rollback output"
for marker in "$probe_name" "$probe_mail" "$probe_phone" "smoke-a@kitbase.test" "smoke-b@kitbase.test" "Smoke a" "Smoke b" "Backup probe task" "After backup probe" "Upgrade probe" "Rollback probe"; do
  ! grep -qiF -- "$marker" "$work/rollback-output.log" || die "'$marker' appears in rollback output, logs or ops_run"
done
! secrets_in "$work/rollback-output.log" || die "a secret value was printed by a rollback or cleanup"
pass "versions from -> to, step names, times and codes only; no personal data, no secret"

# ---------------------------------------------------------------------------
# C14-S06: ./kitbase status and report on the running install (ADR-023 §8)
# ---------------------------------------------------------------------------
services_ready() {
  local service
  for service in postgres api workers; do
    [[ "$(docker inspect --format '{{.State.Health.Status}}' "$(container "$service")" 2>/dev/null || true)" == healthy ]] || return 1
  done
  for service in backup caddy; do
    [[ "$(docker inspect --format '{{.State.Status}}' "$(container "$service")" 2>/dev/null || true)" == running ]] || return 1
  done
  return 0
}
wait_services() {
  local deadline=$((SECONDS + 180))
  until services_ready; do
    ((SECONDS < deadline)) || die "$1: services not ready: $(dc ps --all --format '{{.Service}}={{.State}}/{{.Health}}' 2>&1 | tr '\n' ' ')"
    sleep 2
  done
}

step "C14-S06: ./kitbase status shows version, services, certificate and backups"
wait_services "before status"
kb status >"$work/status.log" 2>"$work/status.err" || die "status failed: $(cat "$work/status.err")"
grep -q '^Version: ' "$work/status.log" || die "status has no Version: $(cat "$work/status.log")"
for service in 'web and API (api)' 'background jobs (workers)' 'database (postgres)' 'backup service (backup)' 'HTTPS (caddy)'; do
  grep -qF "  $service: running" "$work/status.log" || die "$service not running in status: $(cat "$work/status.log")"
done
grep -q 'HTTPS certificate: expires ' "$work/status.log" || die "status has no certificate expiry"
grep -qE '^  Free space: [0-9]+ MB$' "$work/status.log" || die "status has no free space"
grep -q '^  Last successful: ok at ' "$work/status.log" || die "status has no last successful backup"
! grep -q 'status.service_down' "$work/status.log" || die "status reports a service down: $(cat "$work/status.log")"
grep -q 'status.cert_expiring' "$work/status.log" || die "status does not warn about the 12-hour CI certificate"
awk '/status\.cert_expiring/ { c = NR } /^Version: / { v = NR } END { exit !(c && v && c < v) }' "$work/status.log" ||
  die "status.cert_expiring is not before Version:"
pass "version, five services running, certificate, free space and last backup; expiring certificate warned before the version"

step "C14-S06: status and report change nothing"
psql_install "insert into platform.ops_run (kind, outcome, started_at, finished_at, details) values ('drill', 'ok', now(), now(), '{\"file\":\"backup-NguyenVanA.dump\",\"backup_file\":\"backup-NguyenVanA.dump\",\"pre_restore_file\":\"backup-NguyenVanA.dump\"}')" >/dev/null
[[ "$(psql_install "select count(*) from platform.ops_run where kind = 'drill' and details->>'backup_file' = 'backup-NguyenVanA.dump'")" == 1 ]] ||
  die "drill row with the installer-chosen file name was not inserted"
ops_before="$(psql_install "select (select count(*) from platform.ops_run) || '|' || (select count(*) from platform.ops_alert)")"
env_before="$(cksum <"$install/kitbase.env")"
backups_before="$(listing)"
kb status >"$work/status-ro.log" 2>&1 || die "second status failed: $(cat "$work/status-ro.log")"
kb report --since 48 >"$work/report.log" 2>&1 || die "report --since 48 failed: $(cat "$work/report.log")"
ops_after="$(psql_install "select (select count(*) from platform.ops_run) || '|' || (select count(*) from platform.ops_alert)")"
env_after="$(cksum <"$install/kitbase.env")"
backups_after="$(listing)"
[[ "$ops_after" == "$ops_before" ]] || die "ops tables changed: $ops_before -> $ops_after"
[[ "$env_after" == "$env_before" ]] || die "kitbase.env changed"
[[ "$backups_after" == "$backups_before" ]] || die "backups folder changed: $(diff <(printf '%s\n' "$backups_before") <(printf '%s\n' "$backups_after"))"
pass "ops_run, ops_alert, kitbase.env and the backups folder unchanged by status and report"

step "C14-S06: an open custom.scale alert shows its key and the error guide"
psql_install "insert into platform.ops_alert (key, kind, details) values ('custom.scale:smoke.table', 'custom.scale', '{}'::jsonb)" >/dev/null
kb status >"$work/status-alert.log" 2>&1 || die "status with alert failed: $(cat "$work/status-alert.log")"
psql_install "delete from platform.ops_alert where key = 'custom.scale:smoke.table'" >/dev/null
grep -q '^  ! custom.scale: custom.scale:smoke.table:' "$work/status-alert.log" || die "custom.scale warning: $(cat "$work/status-alert.log")"
grep -q 'Khi gặp lỗi' "$work/status-alert.log" || die "custom.scale warning lacks the guide pointer"
pass "custom.scale alert printed with its key and Khi gặp lỗi, row removed afterwards"

step "C14-S06: status when a service is down still exits 0 and names it"
dc stop workers >/dev/null 2>&1
kb status >"$work/status-workers.log" 2>&1 || {
  dc start workers >/dev/null 2>&1 || true
  die "status when workers stopped failed: $(cat "$work/status-workers.log")"
}
dc start workers >/dev/null 2>&1
wait_services "after starting workers"
grep -qE '^  ! status\.service_down: background jobs \(workers\).*Khi gặp lỗi' "$work/status-workers.log" ||
  die "service_down line: $(cat "$work/status-workers.log")"
pass "workers stopped: status exited 0 with status.service_down for background jobs (workers) and Khi gặp lỗi"

step "C14-S06: report --since 48 creates a private bundle with the expected files"
report_path="$(sed -n 's/^Report created: //p' "$work/report.log" | head -n 1)"
[[ -n "$report_path" && -f "$report_path" ]] || die "report file not found: $(cat "$work/report.log")"
[[ "$report_path" == "$install/reports/kitbase-report-"*".tar.gz" ]] || die "report path: $report_path"
[[ "$(mode_of "$report_path")" == 600 ]] || die "report file mode $(mode_of "$report_path")"
[[ "$(mode_of "$install/reports")" == 700 ]] || die "reports folder mode $(mode_of "$install/reports")"
rm -rf "$work/report"
mkdir -p "$work/report"
tar -xzf "$report_path" -C "$work/report" || die "cannot extract $report_path"
report_dir="$work/report/$(basename "${report_path%.tar.gz}")"
[[ -d "$report_dir" ]] || die "report folder missing: $(ls -A "$work/report")"
for file in status.json release.json images.txt database.json system.txt logs.jsonl summary.txt; do
  [[ -f "$report_dir/$file" ]] || die "report is missing $file: $(ls -A "$report_dir")"
done
for file in status.json release.json database.json; do
  json 'typeof v === "object" && v !== null' <"$report_dir/$file" >/dev/null || die "$file is not valid JSON"
done
grep -q '^since_hours: 48$' "$report_dir/summary.txt" || die "report summary did not keep --since 48: $(cat "$report_dir/summary.txt")"
[[ -s "$report_dir/logs.jsonl" ]] || die "logs.jsonl is empty"
node -e '
const fs = require("fs");
const allowed = new Set("service time level event alert code module queue subscriber purpose duration durationMs responseTime status statusCode reqId requestId err error".split(" "));
const lines = fs.readFileSync(process.argv[1], "utf8").split("\n").filter((line) => line !== "");
if (lines.length === 0) throw new Error("no log lines");
for (const line of lines) {
  const row = JSON.parse(line);
  if (typeof row !== "object" || row === null || Array.isArray(row)) throw new Error("not an object");
  for (const key of Object.keys(row)) {
    if (!allowed.has(key)) throw new Error("unexpected key " + key);
  }
}
' "$report_dir/logs.jsonl" || die "logs.jsonl is not valid allow-listed JSON"
pass "report 600 in reports/ 700: 7 files, valid JSON, since_hours 48, logs.jsonl non-empty with allow-listed keys only"

step "C14-S06: status and report contain no personal data or secret"
db_markers=0
marker_in_db() {
  local n
  n="$(psql_install "select count(*) from $1")"
  [[ "$n" =~ ^[0-9]+$ && "$n" -ge 1 ]] || die "seed marker missing in database: $1 (count '$n')"
  db_markers=$((db_markers + 1))
}
marker_in_db "contacts.contact where name like 'Backup Probe Customer %'"
marker_in_db "contacts.contact where phone like '0987650%'"
marker_in_db "contacts.contact where email like 'backup-probe-%@kitbase.test'"
marker_in_db "contacts.contact where name = 'Rollback probe'"
marker_in_db "tasks.task where title like 'Backup probe task %'"
marker_in_db "tasks.task where title like 'Rollback probe task%'"
marker_in_db "identity.workspace where name = 'Smoke a'"
marker_in_db "identity.workspace where name = 'Smoke b'"
marker_in_db "auth.\"user\" where email = 'smoke-a@kitbase.test'"
marker_in_db "auth.\"user\" where email = 'smoke-b@kitbase.test'"
((db_markers >= 1)) || die "no seeded marker found in the database"
cat "$report_dir"/* "$work/status.log" "$work/report.log" >"$work/report-all.txt"
for marker in "$probe_name" "$probe_mail" "$probe_phone" \
  "smoke-a@kitbase.test" "smoke-b@kitbase.test" "smoke-stranger@kitbase.test" \
  "smoke-mail-test@kitbase.test" "Smoke a" "Smoke b" \
  "Backup probe task" "After backup probe" "Upgrade probe" \
  "Rollback probe" "Rollback probe task" "NguyenVanA" "$domain" "$typed_domain"; do
  ! grep -qiF -- "$marker" "$work/report-all.txt" || die "'$marker' appears in the status or report output"
done
! secrets_in "$work/report-all.txt" || die "a secret value appears in the status or report output"
pass "$db_markers personal-data markers confirmed in the database and absent from status and the 7 report files; no secret"

step "C14-S06: with the database down status and report still render"
dc stop postgres >/dev/null 2>&1
kb status >"$work/status-dbdown.log" 2>&1 || die "status while database down failed: $(cat "$work/status-dbdown.log")"
grep -q 'status.database_unreadable' "$work/status-dbdown.log" || die "no status.database_unreadable: $(cat "$work/status-dbdown.log")"
grep -q 'cannot be read' "$work/status-dbdown.log" || die "no unreadable mark in status"
grep -q '^  Last successful: ok at ' "$work/status-dbdown.log" || die "last successful backup not shown while database is down"
kb report --since 48 >"$work/report-dbdown.log" 2>&1 || die "report while database down failed: $(cat "$work/report-dbdown.log")"
dc start postgres >/dev/null 2>&1
wait_services "after starting database"
dbdown_path="$(sed -n 's/^Report created: //p' "$work/report-dbdown.log" | head -n 1)"
[[ -n "$dbdown_path" && -f "$dbdown_path" ]] || die "report file missing while database down: $(cat "$work/report-dbdown.log")"
rm -rf "$work/report-dbdown"
mkdir -p "$work/report-dbdown"
tar -xzf "$dbdown_path" -C "$work/report-dbdown" || die "cannot extract database-down report"
dbdown_dir="$work/report-dbdown/$(basename "${dbdown_path%.tar.gz}")"
[[ "$(cat "$dbdown_dir/database.json")" == '{"database":"unreadable"}' ]] || die "database.json while database down: $(cat "$dbdown_dir/database.json")"
pass "database stopped: status exited 0 with status.database_unreadable, cannot be read and the last backup from .json; report still made, database.json unreadable"

step "C14-S06: report refuses a non-numeric --since with usage"
if kb report --since abc >"$work/report-usage.log" 2>&1; then die "report accepted --since abc"; fi
grep -qF 'usage: ./kitbase report [--since <hours>]' "$work/report-usage.log" || die "report usage line: $(cat "$work/report-usage.log")"
pass "report --since abc failed with the usage line"

step "Memory (ADR-022 §1: record the peak on a 2 GB server)"
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' \
  $(dc ps --quiet) | sed "s/^$COMPOSE_PROJECT_NAME-//"

printf '\nSMOKE OK\n'
