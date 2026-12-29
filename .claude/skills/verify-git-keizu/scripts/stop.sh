#!/usr/bin/env bash
# Stops the VS Code started by start.sh for one run and removes that run's profile and demo
# repository. Evidence (screenshots, ARIA snapshots, actions.jsonl, vscode.log) is kept.
# Usage: stop.sh [RUN_ID]     (defaults to $KEIZU_VERIFY_RUN)
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

readonly GRACE_SECONDS=10
run_id="${1:-${KEIZU_VERIFY_RUN:-}}"
if [[ ! "${run_id}" =~ ^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$ ]]; then
  echo "usage: stop.sh RUN_ID (or set KEIZU_VERIFY_RUN); use a simple run id, not a path" >&2
  exit 64
fi
run_dir="${RUNS_DIR}/${run_id}"
evidence_dir="${EVIDENCE_ROOT}/${run_id}"
if [[ ! -f "${run_dir}/instance.json" ]]; then
  echo "no run ${run_id} under ${RUNS_DIR}" >&2
  exit 1
fi

pid="$(jq -r '.pid' "${run_dir}/instance.json")"
# Only signal the group if its leader is still the VS Code this run started (pid reuse guard).
# Electron rewrites its process title, so the arguments may be joined by spaces, not NULs.
if [[ -r "/proc/${pid}/cmdline" ]] &&
  { tr '\0' ' ' < "/proc/${pid}/cmdline"; echo; } | sed 's/^/ /; s/$/ /' |
  grep -qF -- " --user-data-dir=${run_dir}/profile "; then
  kill -TERM -- "-${pid}" 2> /dev/null || true
  for _ in $(seq $((GRACE_SECONDS * 4))); do
    kill -0 -- "-${pid}" 2> /dev/null || break
    sleep 0.25
  done
  kill -KILL -- "-${pid}" 2> /dev/null || true
  echo "stopped process group ${pid}"
else
  echo "process ${pid} is not running (or is not this run's VS Code); nothing to signal"
fi

mkdir -p "${evidence_dir}"
cp "${run_dir}/instance.json" "${evidence_dir}/instance.json"
[[ -f "${run_dir}/vscode.log" ]] && cp "${run_dir}/vscode.log" "${evidence_dir}/vscode.log"
# Worktrees of the demo repository live next to it inside run_dir, so this removes them too.
# No -f: Git's read-only object files are still removed when stdin is not a terminal.
rm -r -- "${run_dir}"
echo "removed ${run_dir}; evidence kept in ${evidence_dir}"
