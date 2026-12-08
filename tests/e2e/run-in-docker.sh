#!/usr/bin/env bash
# Runs the Playwright suite inside the official Playwright image, for hosts that cannot run
# Chromium themselves (missing system libraries). The whole repo, including the host's
# node_modules, is mounted at /work; the app server (`next build` + `next start` on port 3100,
# see playwright.config.ts) runs inside the container too. Host networking lets the container
# reach the Postgres from E2E_DATABASE_URL (e.g. 127.0.0.1:55432) and keeps localhost:3100
# identical inside and outside the container.
#
# Usage: tests/e2e/run-in-docker.sh [playwright test args...]
#   e.g. tests/e2e/run-in-docker.sh --project=phone tests/e2e/happy-path.spec.ts
#
# Requirements: Docker, `npm ci` already run on the host (Linux x64), and a .env (or exported
# environment) with E2E_DATABASE_URL pointing at a disposable database.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
IMAGE="${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright:v1.65.2-noble}"

if [[ ! -d "$ROOT/node_modules/@playwright/test" ]]; then
  echo "node_modules is missing: run 'npm ci' first." >&2
  exit 1
fi

env_args=()
for name in E2E_DATABASE_URL E2E_WORKERS E2E_REUSE_SERVER E2E_ALLOW_ANY_DATABASE CI; do
  if [[ -n "${!name:-}" ]]; then env_args+=(-e "$name=${!name}"); fi
done

tty_args=()
if [[ -t 1 ]]; then tty_args=(-t); fi

# Run as the host user so .next/, test-results/ and playwright-report/ stay owned by you.
exec docker run --rm --init "${tty_args[@]}" \
  --network host --ipc=host \
  --user "$(id -u):$(id -g)" \
  -e HOME=/tmp/home \
  -e NEXT_TELEMETRY_DISABLED=1 \
  "${env_args[@]}" \
  -v "$ROOT":/work -w /work \
  "$IMAGE" \
  npx playwright test "$@"
