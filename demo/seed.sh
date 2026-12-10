#!/bin/sh
# Put the vault folder into a good state for a recording, and take it out again.
#
#   sh demo/seed.sh seed    add the five demo credentials
#   sh demo/seed.sh clean   delete them
#
# Every value is generated inside clawkey, so no real provider key is involved.
set -e
CLAWKEY="node $(cd "$(dirname "$0")/.." && pwd)/bin/clawkey.mjs"

NAMES="anthropic/claude-code github/ci openai/prod stripe/test vercel/deploy"

case "${1:-seed}" in
  seed)
    # github/ci is on a one-day schedule so the "due soon" state is visible on
    # camera from the moment it is created. The rest are ordinary periods.
    $CLAWKEY add anthropic/claude-code --generate --every 90
    $CLAWKEY add github/ci             --generate --every 1   --note "deploy workflow"
    $CLAWKEY add openai/prod           --generate --every 90  --note "personal account"
    $CLAWKEY add stripe/test           --generate --every 180
    $CLAWKEY add vercel/deploy         --generate                 # no rotation policy
    echo
    $CLAWKEY list
    ;;
  clean)
    for name in $NAMES; do
      CLAWKEY_YES=1 $CLAWKEY rm "$name" --yes 2>/dev/null || echo "  (skipped $name)"
    done
    $CLAWKEY list
    ;;
  *)
    echo "usage: sh demo/seed.sh [seed|clean]" >&2
    exit 1
    ;;
esac
