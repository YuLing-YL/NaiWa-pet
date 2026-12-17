#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN_SRC="$REPO_DIR/naiwa-pet"
MODE="install"
APPROVE_FP=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dev)
      MODE="dev"
      shift
      ;;
    --approve)
      APPROVE_FP="${2:-}"
      shift 2
      ;;
    *)
      echo "Unknown option: $1" >&2
      echo "Usage: ./install.sh [--dev] [--approve <fingerprint>]" >&2
      exit 1
      ;;
  esac
done

echo "=== NaiWa Pet for Orca Installer ==="

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Error: macOS installer requires macOS (Cocoa + WebKit)." >&2
  exit 1
fi

for cmd in node npm swiftc orca; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: '$cmd' is required. Install Node.js 20+, Xcode Command Line Tools, and Orca CLI first." >&2
    exit 1
  fi
done

echo "[1/4] Installing npm dependencies..."
cd "$REPO_DIR"
npm install --no-audit --no-fund

echo "[2/4] Building NaiWa Pet Orca plugin & native macOS HUD..."
npm run build

echo "[3/4] Running unit tests..."
npm test

echo "[4/4] Validating and loading plugin into Orca..."
orca plugin validate "$PLUGIN_SRC" --json

if [[ "$MODE" == "dev" ]]; then
  if [[ -n "$APPROVE_FP" ]]; then
    orca plugin dev load "$PLUGIN_SRC" --approve "$APPROVE_FP" --json
  else
    orca plugin dev load "$PLUGIN_SRC" --json
  fi
else
  if [[ -n "$APPROVE_FP" ]]; then
    orca plugin install "$PLUGIN_SRC" --approve "$APPROVE_FP" --json
  else
    orca plugin install "$PLUGIN_SRC" --json
  fi
fi

echo ""
echo "NaiWa Pet is loaded in Orca!"
echo "Next steps inside Orca:"
echo "  1. Click 'NaiWa' in the bottom status bar (or run 'NaiWa Pet: Toggle Floating Pet') to open the floating pet."
echo "  2. Open the NaiWa Pet right-sidebar panel to view quota trends and controls."
echo "  3. Right-click (or Control-click) the pet anytime for size, pin, pause, and alert settings."
