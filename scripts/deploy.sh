#!/usr/bin/env bash
# Waits for the Firebase App Hosting rollout of the commit at the tip of main.
# App Hosting builds and rolls out on every push to main, so this script starts nothing:
# it checks that local main is pushed, then follows the rollout of that commit to the end.
#   scripts/deploy.sh            wait for the rollout; prints "bingo deploy complete" on success
#   scripts/deploy.sh --dry-run  report the commit that would ship and the commit live now
set -euo pipefail

readonly PROJECT_ID='bingo-e1be7'
readonly BACKEND_PATH="projects/${PROJECT_ID}/locations/us-east4/backends/bingo"
readonly API_ROOT='https://firebaseapphosting.googleapis.com/v1beta'
readonly POLL_SECONDS=20
readonly TIMEOUT_SECONDS=1200

is_dry_run=false
if [[ "${1:-}" == '--dry-run' ]]; then
  is_dry_run=true
fi

repo_root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
access_token="$(gcloud auth print-access-token)"

# Prints the JSON body of an App Hosting API GET for the given path under the backend.
fetch_backend_json() {
  curl -sf -H "Authorization: Bearer ${access_token}" "${API_ROOT}/${BACKEND_PATH}/$1"
}

# Prints "<rollout state> <commit hash>" for the newest rollout, or for the newest one of the given commit.
describe_rollout() {
  local wanted_commit="${1:-}"
  local builds_json rollouts_json
  builds_json="$(fetch_backend_json 'builds?pageSize=100')"
  rollouts_json="$(fetch_backend_json 'rollouts?pageSize=100')"
  python3 -c '
import json, sys
builds = json.loads(sys.argv[1]).get("builds", [])
rollouts = json.loads(sys.argv[2]).get("rollouts", [])
wanted_commit = sys.argv[3]
commit_by_build = {build["name"]: build.get("source", {}).get("codebase", {}).get("hash", "") for build in builds}
ordered = sorted(rollouts, key=lambda rollout: rollout["createTime"], reverse=True)
for rollout in ordered:
    commit = commit_by_build.get(rollout["build"], "")
    if wanted_commit == "" or commit == wanted_commit:
        print(rollout["state"], commit)
        break
' "$builds_json" "$rollouts_json" "$wanted_commit"
}

git -C "$repo_root" fetch --quiet origin main
branch="$(git -C "$repo_root" rev-parse --abbrev-ref HEAD)"
local_commit="$(git -C "$repo_root" rev-parse HEAD)"
remote_commit="$(git -C "$repo_root" rev-parse origin/main)"
live_rollout="$(describe_rollout)"

echo "branch:        ${branch}"
echo "local HEAD:    ${local_commit}"
echo "origin/main:   ${remote_commit}"
echo "latest rollout: ${live_rollout:-none}"

if [[ "$branch" != 'main' ]]; then
  echo 'error: check out main first' >&2
  exit 1
fi
if [[ "$local_commit" != "$remote_commit" ]]; then
  echo 'error: local main and origin/main differ; pull or push first' >&2
  exit 1
fi

if [[ "$is_dry_run" == true ]]; then
  echo "dry run: would wait for the rollout of ${local_commit}"
  exit 0
fi

elapsed_seconds=0
while (( elapsed_seconds < TIMEOUT_SECONDS )); do
  rollout_state="$(describe_rollout "$local_commit" | cut -d' ' -f1)"
  echo "rollout state: ${rollout_state:-not started}"
  case "$rollout_state" in
    SUCCEEDED)
      echo 'bingo deploy complete'
      exit 0
      ;;
    FAILED|CANCELLED)
      echo "error: rollout ${rollout_state}; see the App Hosting console" >&2
      exit 1
      ;;
  esac
  sleep "$POLL_SECONDS"
  elapsed_seconds=$(( elapsed_seconds + POLL_SECONDS ))
done

echo "error: no finished rollout of ${local_commit} after ${TIMEOUT_SECONDS}s" >&2
exit 1
