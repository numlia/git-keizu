# Shared paths for the verify-git-keizu scripts. Sourced, not executed.
# Everything lives under the checkout's .tmp/ (gitignored) unless KEIZU_VERIFY_HOME says otherwise.
# KEIZU_VERIFY_CACHE may point at an optional shared cache (e.g. ~/.cache) reused across checkouts.

# Inherited repository paths override even git -C and can redirect demo writes.
unset GIT_DIR GIT_WORK_TREE GIT_COMMON_DIR GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES

VERIFY_SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
VERIFY_SKILL_DIR="$(dirname "${VERIFY_SCRIPT_DIR}")"
REPO_ROOT="$(git -C "${VERIFY_SCRIPT_DIR}" rev-parse --show-toplevel)"
STATE_ROOT="${KEIZU_VERIFY_HOME:-${REPO_ROOT}/.tmp/verify-git-keizu}"
CACHE_DIR="${KEIZU_VERIFY_CACHE:-${STATE_ROOT}/cache}"
RUNS_DIR="${STATE_ROOT}/runs"
EVIDENCE_ROOT="${STATE_ROOT}/evidence"

# Pinned so runs are comparable; override for engine-compatibility checks (e.g. 1.74.3).
VSCODE_VERSION="${KEIZU_VERIFY_VSCODE_VERSION:-1.149.0}"
PLAYWRIGHT_VERSION="1.65.2"
VSCODE_DIR="${CACHE_DIR}/vscode-${VSCODE_VERSION}"
PLAYWRIGHT_DIR="${CACHE_DIR}/playwright-core-${PLAYWRIGHT_VERSION}"

resolve_vscode() {
  if [[ -n "${KEIZU_VERIFY_VSCODE:-}" ]]; then
    printf '%s\n' "${KEIZU_VERIFY_VSCODE}"
  else
    printf '%s\n' "${VSCODE_DIR}/VSCode-linux-x64/code"
  fi
}

resolve_playwright() {
  if [[ -n "${KEIZU_VERIFY_PLAYWRIGHT:-}" ]]; then
    printf '%s\n' "${KEIZU_VERIFY_PLAYWRIGHT}"
  else
    printf '%s\n' "${PLAYWRIGHT_DIR}/node_modules/playwright-core/index.mjs"
  fi
}

vscode_layout_ready() {
  local root="$1/VSCode-linux-x64"
  [[ -f "$root/code" && -x "$root/code" && -x "$root/bin/code" &&
     -s "$root/resources/app/product.json" && -s "$root/resources/app/out/main.js" ]]
}

vscode_ready() {
  if [[ -n "${KEIZU_VERIFY_VSCODE:-}" ]]; then
    [[ -f "$KEIZU_VERIFY_VSCODE" && -x "$KEIZU_VERIFY_VSCODE" ]]
    return
  fi
  # Older setups kept the archive beside the destination until extraction succeeded.
  [[ ! -e "${VSCODE_DIR}.tar.gz" && ! -e "${VSCODE_DIR}.tar.gz.part" ]] &&
    vscode_layout_ready "$VSCODE_DIR"
}
