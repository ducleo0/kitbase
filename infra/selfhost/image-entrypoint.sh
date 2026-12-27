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
  # migrate [migrate | bootstrap | plan | list] [--database <name>]: restore
  # and drill run them on a second database of the same server (ADR-023 §7).
  # `list` needs no database and is read by build-release.sh (ADR-023 §1).
  migrate)
    [ "$#" -gt 0 ] || set -- migrate
    case "$1" in
      migrate | bootstrap | plan | list) run apps/api/src/migrate.ts "$@" ;;
      *)
        echo "Usage: kitbase-image migrate [migrate | bootstrap | plan | list] [--database <name>]" >&2
        exit 64
        ;;
    esac
    ;;
  api) run apps/api/src/index.ts ;;
  workers) run apps/workers/src/index.ts ;;
  # Reads kitbase.env on stdin: `docker run --rm -i kitbase:<v> check-config < kitbase.env`
  check-config) run packages/platform/check-config-cli.ts ;;
  # Background job failures (C04): list [--unresolved] | retry|discard <id> --reason <text>
  jobs) run packages/platform/events/operations-cli.ts "$@" ;;
  # One direct send through the configured SMTP server (C15-S03, ADR-022 §5)
  mail-test) run packages/platform/mail/mail-test-cli.ts "$@" ;;
  # Filtered log lines for the diagnostics report (C14-S06, ADR-023 §8)
  report-filter) run packages/platform/ops/report-filter-cli.ts "$@" ;;
  # Rendered status summary from raw facts (C14-S06, ADR-023 §8)
  status-render) run packages/platform/ops/status-cli.ts "$@" ;;
  *)
    echo "Usage: kitbase-image migrate | api | workers | check-config | jobs | mail-test" >&2
    exit 64
    ;;
esac
