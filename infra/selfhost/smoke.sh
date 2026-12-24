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
cleanup() {
  local code=$?
  if [[ "${SMOKE_KEEP:-}" == 1 ]]; then
    printf '\nKept project %s in %s\n' "$COMPOSE_PROJECT_NAME" "$install"
  else
    (cd "$install" && docker compose --env-file kitbase.env down --volumes --remove-orphans >/dev/null 2>&1) || true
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
  for name in POSTGRES_PASSWORD KITBASE_APP_DB_PASSWORD KITBASE_SYS_DB_PASSWORD AUTH_SECRET INVITATION_TOKEN_SECRET SMTP_PASSWORD; do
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

step "AC6: compose.yaml ships five services, only caddy publishes ports"
# Placeholder values only: `config` prints them.
sed -e 's/^KITBASE_DOMAIN=$/KITBASE_DOMAIN=example.test/' \
  -e 's/^KITBASE_ADMIN_EMAIL=$/KITBASE_ADMIN_EMAIL=admin@example.test/' -e 's/^SMTP_HOST=$/SMTP_HOST=smtp.example.test/' \
  -e 's/^SMTP_USER=$/SMTP_USER=user/' -e 's/^SMTP_PASSWORD=$/SMTP_PASSWORD=placeholder/' \
  -e 's/^MAIL_FROM_ADDRESS=$/MAIL_FROM_ADDRESS=no-reply@example.test/' \
  "$install/kitbase.env.example" >"$work/shape.env"
COMPOSE_FILE="$install/compose.yaml" docker compose \
  --project-directory "$install" --env-file "$work/shape.env" config --format json |
  node -e '
    const c = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const names = Object.keys(c.services).sort().join(",");
    if (names !== "api,caddy,migrate,postgres,workers") throw new Error("services: " + names);
    for (const [name, s] of Object.entries(c.services)) {
      if (name !== "caddy" && s.ports?.length) throw new Error(name + " publishes ports");
      const restart = name === "migrate" ? "no" : "unless-stopped";
      if (s.restart !== restart) throw new Error(name + " restart " + s.restart);
    }
    const published = c.services.caddy.ports.map((p) => p.published + "/" + p.protocol).sort().join(",");
    if (published !== "443/tcp,80/tcp") throw new Error("caddy ports " + published);
    if (!c.volumes["postgres-data"]) throw new Error("postgres-data volume missing");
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
pass "postgres, migrate, api, workers, caddy; no Mailpit; database not published; SMTP only to api and workers"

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
for service in postgres api workers caddy; do
  policy="$(docker inspect --format '{{.HostConfig.RestartPolicy.Name}}' "$(container "$service")")"
  [[ "$policy" == unless-stopped ]] || die "$service restart policy $policy"
done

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
counts() {
  dc exec -T postgres psql -U postgres -d kitbase -At -c "
    select n.nspname || '.' || c.relname || '=' ||
      (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema', 'pgboss')
      and n.nspname not like 'pg_toast%' order by 1"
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
mark="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
sleep 1
kb up >"$work/up2.log" 2>&1 || {
  cat "$work/up2.log"
  die "second up"
}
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
docker start "$(container api)" "$(container workers)" "$(container caddy)" >/dev/null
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
    pnpm exec vitest run tests/contract/tenant-isolation.test.ts
  KITBASE_INSTALL_DATABASE_URL="$(pg_url postgres "$(env_value POSTGRES_PASSWORD)")" \
    KITBASE_INSTALL_APP_DATABASE_URL="$(pg_url kitbase_app "$(env_value KITBASE_APP_DB_PASSWORD)")" \
    KITBASE_INSTALL_WORKSPACES="${workspaces[0]},${workspaces[1]}" \
    KITBASE_INSTALL_SNAPSHOTS="$snapshots" \
    pnpm exec vitest run --config tests/selfhost/vitest.config.ts
) || die "isolation checks"
pass "C01-S09 suite and install database checks"

step "Memory (ADR-022 §1: record the peak on a 2 GB server)"
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' \
  $(dc ps --quiet) | sed "s/^$COMPOSE_PROJECT_NAME-//"

printf '\nSMOKE OK\n'
