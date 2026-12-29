#!/usr/bin/env bash
# One-time preparation: makes sure a Linux VS Code build and playwright-core are in the cache.
# VS Code is downloaded here (nothing is executed from it). playwright-core is not installed by
# this script: when it is missing, the script prints the install command for a person to run.
# Usage: setup.sh            (idempotent; prints the resolved paths; exit 2 = action needed)
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

mkdir -p "${CACHE_DIR}"

vscode="$(resolve_vscode)"
if vscode_ready; then
  echo "vscode: ${vscode} (present)"
elif [[ -n "${KEIZU_VERIFY_VSCODE:-}" ]]; then
  echo "KEIZU_VERIFY_VSCODE=${KEIZU_VERIFY_VSCODE} is not an executable" >&2
  exit 1
else
  (
    flock -x 9
    if vscode_ready; then
      echo "vscode: ${vscode} (present)"
      exit 0
    fi
    if [[ -e "$VSCODE_DIR" || -L "$VSCODE_DIR" || -e "${VSCODE_DIR}.tar.gz" || -e "${VSCODE_DIR}.tar.gz.part" ]]; then
      echo "Incomplete VS Code cache at ${VSCODE_DIR}; inspect it or use a fresh cache" >&2
      exit 1
    fi
    # Keep partial downloads and extraction invisible to readers, even on interruption.
    stage="$(mktemp -d "${VSCODE_DIR}.tmp.XXXXXXXX")"
    trap 'rm -r -- "$stage"' EXIT
    echo "downloading VS Code ${VSCODE_VERSION} ..."
    curl -fsSL --retry 3 -o "$stage/archive.tar.gz" \
      "https://update.code.visualstudio.com/${VSCODE_VERSION}/linux-x64/stable"
    mkdir "$stage/build"
    if ! tar -xzf "$stage/archive.tar.gz" -C "$stage/build"; then
      echo 'Failed to extract the VS Code archive' >&2
      exit 1
    fi
    if ! vscode_layout_ready "$stage/build"; then
      echo 'Incomplete VS Code archive' >&2
      exit 1
    fi
    mv -T -- "$stage/build" "$VSCODE_DIR"
    echo "vscode: ${vscode} (downloaded)"
  ) 9>>"${VSCODE_DIR}.lock"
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
