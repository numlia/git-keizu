#!/usr/bin/env bash
# Starts an isolated VS Code that loads this checkout's development build of Git Keizu
# (--extensionDevelopmentPath) on a fresh demo repository, with CDP on a free local port.
# Usage: start.sh [--run-id ID] [--repo PATH] [--port PORT] [--locale en] [--no-build]
#   --repo      open an existing repository instead of a fresh demo (operations will change it)
#   --no-build  skip `pnpm run compile` (only when out/ is known to match the sources)
# Prints `export KEIZU_VERIFY_RUN=<id>` on success; keizu.mjs and stop.sh need that id.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

readonly READY_TIMEOUT_MS=90000
run_id="$(date +%Y%m%d-%H%M%S)-$$"
repo=""
port=""
locale="en"
build=1
while [[ $# -gt 0 ]]; do
  case "$1" in
    --run-id) run_id="$2"; shift 2 ;;
    --repo) repo="$(cd "$2" && pwd)"; shift 2 ;;
    --port) port="$2"; shift 2 ;;
    --locale) locale="$2"; shift 2 ;;
    --no-build) build=0; shift ;;
    *) echo "unknown argument: $1" >&2; exit 64 ;;
  esac
done

vscode="$(resolve_vscode)"
playwright="$(resolve_playwright)"
if [[ ! -x "${vscode}" || ! -f "${playwright}" ]]; then
  echo "VS Code or playwright-core is missing; run ${VERIFY_SCRIPT_DIR}/setup.sh first" >&2
  exit 1
fi
if [[ ! -d "${REPO_ROOT}/node_modules" ]]; then
  echo "node_modules is missing in ${REPO_ROOT}; run pnpm install there first" >&2
  exit 1
fi

run_dir="${RUNS_DIR}/${run_id}"
evidence_dir="${EVIDENCE_ROOT}/${run_id}"
if [[ -e "${run_dir}" ]]; then
  echo "run ${run_id} already exists at ${run_dir}" >&2
  exit 1
fi

if [[ ${build} -eq 1 ]]; then
  (cd "${REPO_ROOT}" && pnpm run compile > /dev/null)
fi
if [[ ! -f "${REPO_ROOT}/out/extension.js" || ! -f "${REPO_ROOT}/out/web.min.js" ]]; then
  echo "out/extension.js or out/web.min.js is missing; run without --no-build" >&2
  exit 1
fi

mkdir -p "${run_dir}/profile/User" "${run_dir}/extensions" "${evidence_dir}"
cp "${VERIFY_SCRIPT_DIR}/settings.json" "${run_dir}/profile/User/settings.json"
if [[ -z "${repo}" ]]; then
  bash "${REPO_ROOT}/scripts/readme-media/make-demo-repo.sh" "${run_dir}/demo" > /dev/null
  repo="${run_dir}/demo/trailmap"
fi
if [[ -z "${port}" ]]; then
  port="$(node "${VERIFY_SCRIPT_DIR}/keizu.mjs" free-port)"
fi

# setsid makes VS Code the leader of its own process group, so stop.sh can end exactly this
# instance (and its helpers) without matching process names.
setsid "${vscode}" \
  "--extensionDevelopmentPath=${REPO_ROOT}" \
  "--user-data-dir=${run_dir}/profile" \
  "--extensions-dir=${run_dir}/extensions" \
  "--remote-debugging-port=${port}" \
  --disable-workspace-trust --skip-welcome --skip-release-notes --disable-telemetry \
  "--locale=${locale}" --new-window "${repo}" \
  > "${run_dir}/vscode.log" 2>&1 < /dev/null &
pid=$!

jq -n \
  --arg runId "${run_id}" --argjson pid "${pid}" --argjson port "${port}" \
  --arg repoRoot "${REPO_ROOT}" --arg repo "${repo}" --arg vscode "${vscode}" \
  --arg playwright "${playwright}" --arg locale "${locale}" \
  --arg runDir "${run_dir}" --arg evidenceDir "${evidence_dir}" \
  --arg buildHead "$(git -C "${REPO_ROOT}" rev-parse HEAD)" \
  --arg dirty "$(git -C "${REPO_ROOT}" status --porcelain -- src web)" \
  --argjson outMtime "$(stat -c %Y "${REPO_ROOT}/out/extension.js")" \
  --arg startedAt "$(date -Iseconds)" \
  '{runId: $runId, pid: $pid, port: $port, repoRoot: $repoRoot, repo: $repo, vscode: $vscode,
    playwright: $playwright, locale: $locale, runDir: $runDir, evidenceDir: $evidenceDir,
    buildHead: $buildHead, buildDirty: ($dirty != ""), outMtime: $outMtime, startedAt: $startedAt}' \
  > "${run_dir}/instance.json"

if ! KEIZU_VERIFY_RUN="${run_id}" node "${VERIFY_SCRIPT_DIR}/keizu.mjs" wait-ready --timeout "${READY_TIMEOUT_MS}"; then
  echo "VS Code did not become ready; log: ${evidence_dir}/vscode.log (kept by stop.sh)" >&2
  bash "${VERIFY_SCRIPT_DIR}/stop.sh" "${run_id}" >&2 || true
  exit 1
fi

echo "ready: run ${run_id}, pid ${pid}, CDP 127.0.0.1:${port}"
echo "repo: ${repo}"
echo "evidence: ${evidence_dir}"
echo "export KEIZU_VERIFY_RUN=${run_id}"
