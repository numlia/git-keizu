#!/usr/bin/env bash
# Verify the entire push destination set, including pushurl and Git URL rewrites.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
run_id="${KEIZU_VERIFY_RUN:?Set KEIZU_VERIFY_RUN}"
[[ "${run_id}" =~ ^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$ ]] || exit 64
run="${RUNS_DIR}/${run_id}"
repo="${run}/demo/trailmap"
if [[ ! -f "${run}/instance.json" ]] ||
  ! jq -e --arg repo "${repo}" '.repo == $repo and .locale == "ja"' "${run}/instance.json" >/dev/null; then
  echo "Requires this run's Japanese demo" >&2
  exit 1
fi
if [[ "${GIT_ALLOW_PROTOCOL:-}" != file || "${GIT_CONFIG_GLOBAL:-}" != /dev/null ||
      "${GIT_CONFIG_NOSYSTEM:-}" != 1 ]]; then
  echo 'Use the isolated Git environment from SKILL.md' >&2
  exit 1
fi
names="$(git -C "${repo}" remote)"
case "${names}" in
  origin|$'backup\norigin') ;;
  *) echo 'Unexpected remotes; do not push' >&2; exit 1 ;;
esac
for name in ${names}; do
  target="${run}/${name}.git"
  urls="$(git -C "${repo}" remote get-url --push --all "${name}")"
  if [[ "${urls}" != "${target}" || "$(realpath -e "${target}")" != "${target}" ||
        "$(git -C "${target}" rev-parse --is-bare-repository)" != true ]]; then
    echo "Unsafe push target for ${name}; do not push" >&2
    exit 1
  fi
  echo "${name}: ${target}"
  git -C "${target}" for-each-ref --format='%(objectname) %(refname)' refs/tags
done
