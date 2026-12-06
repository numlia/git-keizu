#!/usr/bin/env bash
# One-time preparation: makes sure a Linux VS Code build and playwright-core are in the cache.
# VS Code is downloaded here (nothing is executed from it). playwright-core is not installed by
# this script: when it is missing, the script prints the install command for a person to run.
# Usage: setup.sh            (idempotent; prints the resolved paths; exit 2 = action needed)
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

mkdir -p "${CACHE_DIR}"

vscode="$(resolve_vscode)"
if [[ -x "${vscode}" ]]; then
  echo "vscode: ${vscode} (present)"
elif [[ -n "${KEIZU_VERIFY_VSCODE:-}" ]]; then
  echo "KEIZU_VERIFY_VSCODE=${KEIZU_VERIFY_VSCODE} is not an executable" >&2
  exit 1
else
  archive="${CACHE_DIR}/vscode-${VSCODE_VERSION}.tar.gz"
  echo "downloading VS Code ${VSCODE_VERSION} ..."
  curl -fsSL --retry 3 -o "${archive}.part" \
    "https://update.code.visualstudio.com/${VSCODE_VERSION}/linux-x64/stable"
  mv "${archive}.part" "${archive}"
  mkdir -p "${VSCODE_DIR}"
  tar -xzf "${archive}" -C "${VSCODE_DIR}"
  rm "${archive}"
  echo "vscode: ${vscode} (downloaded)"
fi

playwright="$(resolve_playwright)"
if [[ -f "${playwright}" ]]; then
  echo "playwright: ${playwright} (present)"
elif [[ -n "${KEIZU_VERIFY_PLAYWRIGHT:-}" ]]; then
  echo "KEIZU_VERIFY_PLAYWRIGHT=${KEIZU_VERIFY_PLAYWRIGHT} does not exist" >&2
  exit 1
else
  mkdir -p "${PLAYWRIGHT_DIR}"
  # A package.json of its own keeps npm from walking up to the repository's package.json.
  [[ -f "${PLAYWRIGHT_DIR}/package.json" ]] ||
    printf '{ "name": "verify-git-keizu-playwright", "private": true }\n' > "${PLAYWRIGHT_DIR}/package.json"
  echo "playwright-core ${PLAYWRIGHT_VERSION} is missing. Install it with:" >&2
  echo "  npm install --prefix ${PLAYWRIGHT_DIR} --no-audit --no-fund --ignore-scripts playwright-core@${PLAYWRIGHT_VERSION}" >&2
  echo "or point KEIZU_VERIFY_PLAYWRIGHT at an existing playwright(-core)/index.mjs" >&2
  exit 2
fi
