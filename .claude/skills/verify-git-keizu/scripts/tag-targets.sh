#!/usr/bin/env bash
# Verify the entire push destination set, including pushurl and Git URL rewrites.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
run_id="${KEIZU_VERIFY_RUN:?Set KEIZU_VERIFY_RUN}"
[[ "${run_id}" =~ ^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$ ]] || exit 64
run="${RUNS_DIR}/${run_id}"
repo="${run}/demo/trailmap"
if [[ ! -f "${run}/instance.json" ]] || ! node -e '
  const { repo, locale } = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
  if (repo !== process.argv[2] || locale !== "ja") process.exit(1);
' "${run}/instance.json" "${repo}"; then
  echo "Requires this run's Japanese demo" >&2
  exit 1
fi
if [[ "${GIT_ALLOW_PROTOCOL:-}" != file || "${GIT_CONFIG_GLOBAL:-}" != /dev/null ||
      "${GIT_CONFIG_NOSYSTEM:-}" != 1 ]]; then
  echo 'Use the isolated Git environment from SKILL.md' >&2
  exit 1
fi
# Command substitution would discard trailing newlines in a path or an empty final URL.
matches_lines() {
  cmp -s - <(printf '%s\n' "$@")
}

names="$(git -C "${repo}" remote)"
case "${names}" in
  origin|$'backup\norigin') ;;
  *) echo 'Unexpected remotes; do not push' >&2; exit 1 ;;
esac
for name in ${names}; do
  target="${run}/${name}.git"
  # Git can discover a different repository or store its refs in a separate common directory.
  if ! git -C "${repo}" remote get-url --push --all "${name}" | matches_lines "${target}" ||
    ! git -C "${target}" rev-parse --absolute-git-dir --path-format=absolute --git-common-dir --is-bare-repository |
      matches_lines "${target}" "${target}" true; then
    echo "Unsafe push target for ${name}; do not push" >&2
    exit 1
  fi
  echo "${name}: ${target}"
  git -C "${target}" for-each-ref --format='%(objectname) %(refname)' refs/tags
done
