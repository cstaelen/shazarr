#!/usr/bin/env bash
#
# Drive the issues referenced by the top entry of CHANGELOG.md through the
# release cycle: label them when the fix reaches the pre-release, close them
# when the version ships.
#
#   label-changelog-issues.sh --add "pre-release" --comment-on-add "$TEXT"
#   label-changelog-issues.sh --remove "pre-release" \
#                             --close-if-labeled "pre-release" \
#                             --comment-on-close "$TEXT"
#
# Issue housekeeping is a courtesy to reporters, so a per-issue failure warns
# and carries on rather than taking the pipeline down: the tag, the builds and
# the release are what matter. Needs GH_REPO, and a GH_TOKEN with issues:write.
set -uo pipefail

add=""
remove=""
comment=""
comment_close=""
close_label=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --add)              add="${2:-}";           shift 2 || shift ;;
    --remove)           remove="${2:-}";        shift 2 || shift ;;
    --comment-on-add)   comment="${2:-}";       shift 2 || shift ;;
    --comment-on-close) comment_close="${2:-}"; shift 2 || shift ;;
    --close-if-labeled) close_label="${2:-}";   shift 2 || shift ;;
    *)
      echo "Usage: $0 [--add LABEL] [--remove LABEL] [--comment-on-add TEXT]" \
           "[--close-if-labeled LABEL] [--comment-on-close TEXT]" >&2
      exit 1 ;;
  esac
done

: "${GH_REPO:?GH_REPO must be set}"

here="$(cd "$(dirname "$0")" && pwd)"

# 'set -e' is off for the per-issue calls below, so the one command that must
# not fail quietly is checked by hand: otherwise a broken changelog yields an
# empty list, touches nothing and still reports success.
if ! body="$("$here/changelog-entry.sh" body)"; then
  echo "::warning::could not read the changelog entry, no issue was touched"
  exit 0
fi

# \b matters: without it '#1c6f6d' yields '#1' and labels issue 1.
refs="$(printf '%s\n' "$body" | grep -oE '#[0-9]+\b' | tr -d '#' | sort -un)"
if [ -z "$refs" ]; then
  echo "No issue referenced in the changelog entry."
  exit 0
fi

# gh leaves path segments alone, and label names hold spaces and colons.
urlencode() { jq -rn --arg s "$1" '$s|@uri'; }

post_comment() {
  if jq -n --arg body "$2" '{body: $body}' |
    gh api --method POST "repos/$GH_REPO/issues/$1/comments" \
      --input - >/dev/null 2>&1; then
    echo "  #$1 commented"
  else
    echo "::warning::could not comment on #$1"
  fi
}

for n in $refs; do
  # One read serves everything below: it tells an issue from a pull request,
  # it catches whatever only looks like a ref (a 6-digit hex colour just
  # 404s), and it records which labels were there and whether the issue was
  # still open BEFORE this run touched anything.
  issue="$(gh api "repos/$GH_REPO/issues/$n" 2>/dev/null)" || issue=""

  if [ -z "$issue" ]; then
    echo "  #$n not found, skipped"
    continue
  fi
  if printf '%s' "$issue" | jq -e 'has("pull_request")' >/dev/null; then
    echo "  #$n is a pull request, skipped"
    continue
  fi

  # A label that is not on the issue 404s, which is the no-op we want.
  if [ -n "$remove" ] && gh api --method DELETE \
    "repos/$GH_REPO/issues/$n/labels/$(urlencode "$remove")" >/dev/null 2>&1; then
    echo "  #$n -$remove"
  fi

  # Adding a label already present is a no-op, so the add is skipped outright
  # rather than resent: whether it was there is also what decides the comment
  # below, and the API would answer 200 either way.
  added=0
  if [ -n "$add" ]; then
    if printf '%s' "$issue" | jq -e --arg l "$add" \
      '[.labels[].name] | index($l)' >/dev/null; then
      echo "  #$n already has $add"
    elif gh api --method POST "repos/$GH_REPO/issues/$n/labels" \
      -f "labels[]=$add" >/dev/null 2>&1; then
      echo "  #$n +$add"
      added=1
    else
      echo "::warning::could not add $add to #$n"
    fi
  fi

  # Only on a label that was genuinely new. A comment is not idempotent the
  # way a label is: posting one per run would notify every reporter again on
  # every merge to main for as long as the version stays a pre-release.
  if [ -n "$comment" ] && [ "$added" = 1 ]; then
    post_comment "$n" "$comment"
  fi

  # Last, so the label is already off the issue when the close event lands.
  # Only the issues this pipeline had marked are closed: dropping the label by
  # hand during the cycle is how you say "not this one" without editing a
  # changelog entry that is already tagged.
  # An issue closed by hand earlier is left alone: it is not reopened to be
  # closed again, and its reporter is not notified a second time. Same reason
  # as the comment above, the state read at the top of the loop is what
  # decides, since a second PATCH would answer 200 all the same.
  if [ -n "$close_label" ]; then
    if ! printf '%s' "$issue" | jq -e --arg l "$close_label" \
      '[.labels[].name] | index($l)' >/dev/null; then
      echo "  #$n does not carry $close_label, left open"
    elif ! printf '%s' "$issue" | jq -e '.state == "open"' >/dev/null; then
      echo "  #$n already closed"
    else
      # The reason goes in before the close event so it reads above it in the
      # thread rather than under it. A close that fails after it leaves the
      # issue open and warns, and a re-run would comment twice: that only
      # happens on a path already broken and already visible in the logs.
      if [ -n "$comment_close" ]; then
        post_comment "$n" "$comment_close"
      fi
      if gh api --method PATCH "repos/$GH_REPO/issues/$n" \
        -f state=closed -f state_reason=completed >/dev/null 2>&1; then
        echo "  #$n closed"
      else
        echo "::warning::could not close #$n"
      fi
    fi
  fi
done
