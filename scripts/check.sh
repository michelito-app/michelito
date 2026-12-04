#!/usr/bin/env bash
# The same checks as CI (.github/workflows/ci.yml), in one command, before a commit or a merge.
#
#   scripts/check.sh            # everything: Python and frontend
#   scripts/check.sh python     # pytest, ruff, mypy, check_private, check_spanish
#   scripts/check.sh frontend   # oxlint, tsc, vitest, build
#
# Stops at the first failing step and says which one. Playwright (npm run e2e) is not included:
# it is slow and needs free ports; run it on its own when the UI changes.
set -euo pipefail

scope="${1:-all}"
case "$scope" in
  all | python | frontend) ;;
  *)
    echo "Usage: $0 [all|python|frontend]" >&2
    exit 2
    ;;
esac

root="$(git -C "$(dirname -- "$0")" rev-parse --show-toplevel)"
cd "$root"

step() {
  local name="$1"
  shift
  printf '==> %s\n' "$name"
  if ! "$@"; then
    printf 'FAILED: %s\n' "$name" >&2
    exit 1
  fi
}

if [[ "$scope" != frontend ]]; then
  step "ruff check" uv run --frozen ruff check src tests scripts
  step "ruff format" uv run --frozen ruff format --check src tests scripts
  step "mypy" uv run --frozen --with mypy mypy --ignore-missing-imports src
  step "check_private" uv run --frozen python scripts/check_private.py
  step "check_spanish" uv run --frozen python scripts/check_spanish.py
  step "pytest" uv run --frozen pytest -q
fi

if [[ "$scope" != python ]]; then
  if [[ ! -d frontend/node_modules ]]; then
    echo "frontend/node_modules is missing: run 'npm ci' in frontend/ first." >&2
    exit 1
  fi
  step "oxlint" npm --prefix frontend run --silent lint
  step "tsc" npm --prefix frontend run --silent typecheck
  step "vitest" npm --prefix frontend run --silent test
  step "build" npm --prefix frontend run --silent build
fi

echo "All checks passed ($scope)."
