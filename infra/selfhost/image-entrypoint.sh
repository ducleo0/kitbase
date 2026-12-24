#!/bin/sh
# Entry point of the Kitbase image (ADR-022 §1). The TypeScript sources run
# through the pinned tsx; no bundling, so module migration paths stay valid.
set -eu
cd /app
run() {
  exec node --import tsx "$@"
}
command="${1:-}"
[ "$#" -gt 0 ] && shift
case "$command" in
  migrate) run apps/api/src/migrate.ts migrate ;;
  api) run apps/api/src/index.ts ;;
  workers) run apps/workers/src/index.ts ;;
  # Reads kitbase.env on stdin: `docker run --rm -i kitbase:<v> check-config < kitbase.env`
  check-config) run packages/platform/check-config-cli.ts ;;
  # Background job failures (C04): list [--unresolved] | retry|discard <id> --reason <text>
  jobs) run packages/platform/events/operations-cli.ts "$@" ;;
  # One direct send through the configured SMTP server (C15-S03, ADR-022 §5)
  mail-test) run packages/platform/mail/mail-test-cli.ts "$@" ;;
  *)
    echo "Usage: kitbase-image migrate | api | workers | check-config | jobs | mail-test" >&2
    exit 64
    ;;
esac
