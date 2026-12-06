#!/usr/bin/env bash
#
# Report the release attached to a tag, as "<state> <id>":
#
#   none             no release for this tag yet
#   prerelease <id>  the cycle is still open
#   latest <id>      this version already shipped
#
# Only a genuine 404 means "nothing published yet". Any other failure exits
# non-zero instead of answering: read as a clear field, a rate limit or a 5xx
# would let a caller move the tag of a version that is already out.
set -uo pipefail

: "${GH_REPO:?GH_REPO must be set}"
tag="${1:?usage: release-state.sh TAG}"

if body="$(gh api "repos/$GH_REPO/releases/tags/$tag" 2>/dev/null)"; then
  # 'latest' also covers a prerelease field that is missing or null: both mean
  # the cycle is not open, and refusing to touch it is the safe reading.
  printf '%s' "$body" |
    jq -r 'if .prerelease then "prerelease \(.id)" else "latest \(.id)" end'
  exit 0
fi

# gh leaves the error body on stdout and GitHub states the code inside it.
# Reading that rather than gh's human-facing message, which is free to change.
if [ "$(printf '%s' "$body" | jq -r '.status // ""' 2>/dev/null)" = "404" ]; then
  echo "none"
  exit 0
fi

echo "release-state: cannot read the release for $tag, refusing to guess" >&2
exit 1
