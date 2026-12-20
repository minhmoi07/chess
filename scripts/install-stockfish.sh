#!/usr/bin/env bash
# Tải Stockfish chính thức (bản universal, tự chọn CPU) vào ./engine/stockfish.
# Có thể đổi phiên bản: STOCKFISH_TAG=sf_19 bash scripts/install-stockfish.sh
# Hoặc tải lại: FORCE=1 bash scripts/install-stockfish.sh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENGINE_DIR="$ROOT_DIR/engine"
BIN="$ENGINE_DIR/stockfish"
TAG="${STOCKFISH_TAG:-sf_19}"
FORCE="${FORCE:-0}"
mkdir -p "$ENGINE_DIR"

if [[ -x "$BIN" && "$FORCE" != "1" && -z "${STOCKFISH_URL:-}" ]]; then
  VERSION="$(cat "$ENGINE_DIR/STOCKFISH_VERSION" 2>/dev/null || echo 'Stockfish')"
  echo "Stockfish đã có sẵn: $VERSION ($BIN). Đặt FORCE=1 để tải lại."
  exit 0
fi

OS="$(uname -s)"
ARCH="$(uname -m)"

if [[ -n "${STOCKFISH_URL:-}" ]]; then
  URL="$STOCKFISH_URL"
elif [[ "$OS" == "Linux" ]]; then
  case "$ARCH" in
    x86_64|amd64) ASSET="stockfish-linux-x86-64-universal.tar.gz" ;;
    aarch64|arm64) ASSET="stockfish-linux-arm64-universal.tar.gz" ;;
    *)
      echo "Lỗi: chưa hỗ trợ kiến trúc Linux '$ARCH'. Hãy tải Stockfish thủ công rồi đặt tại $BIN (hoặc đặt STOCKFISH_PATH)." >&2
      exit 1
      ;;
  esac
  URL="https://github.com/official-stockfish/Stockfish/releases/download/${TAG}/${ASSET}"
elif [[ "$OS" == "Darwin" ]]; then
  URL="https://github.com/official-stockfish/Stockfish/releases/download/${TAG}/stockfish-macos-universal.tar.gz"
else
  echo "Lỗi: hệ điều hành '$OS' chưa được hỗ trợ bởi script tự động." >&2
  exit 1
fi

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/stockfish-install.XXXXXX")"
cleanup() { rm -rf "$TMP_DIR"; }
trap cleanup EXIT

echo "Đang tải Stockfish từ GitHub: $URL"
ARCHIVE="$TMP_DIR/stockfish-archive"
if command -v curl >/dev/null 2>&1; then
  curl -L --fail --retry 3 --retry-delay 2 --connect-timeout 20 -o "$ARCHIVE" "$URL"
elif command -v wget >/dev/null 2>&1; then
  wget -O "$ARCHIVE" "$URL"
else
  echo "Lỗi: cần curl hoặc wget để tải Stockfish." >&2
  exit 1
fi

if [[ "$URL" == *.zip ]]; then
  command -v unzip >/dev/null 2>&1 || { echo "Lỗi: cần unzip để giải nén." >&2; exit 1; }
  unzip -q "$ARCHIVE" -d "$TMP_DIR/extracted"
else
  mkdir -p "$TMP_DIR/extracted"
  tar -xzf "$ARCHIVE" -C "$TMP_DIR/extracted"
fi

CANDIDATE="$(find "$TMP_DIR/extracted" -type f -size +5M \( -name 'stockfish-linux-*' -o -name 'stockfish-macos-*' -o -name 'stockfish' \) | head -n 1 || true)"
if [[ -z "$CANDIDATE" ]]; then
  CANDIDATE="$(find "$TMP_DIR/extracted" -type f -size +5M -perm -u+x | head -n 1 || true)"
fi
if [[ -z "$CANDIDATE" ]]; then
  echo "Lỗi: không tìm thấy tệp thực thi Stockfish trong gói tải về." >&2
  exit 1
fi

cp "$CANDIDATE" "$BIN.tmp"
chmod 755 "$BIN.tmp"
mv -f "$BIN.tmp" "$BIN"

VERSION="$( (printf 'uci\n'; sleep 0.3; printf 'quit\n') | "$BIN" 2>/dev/null | grep -m1 '^id name ' | sed 's/^id name //' | tr -d '\r' || true )"
if [[ -z "$VERSION" ]]; then
  echo "Lỗi: đã tải tệp nhưng không chạy được Stockfish trên CPU này." >&2
  printf 'uci\nquit\n' | "$BIN" 2>&1 | head -n 5 >&2 || true
  rm -f "$BIN"
  exit 1
fi

echo "$VERSION" > "$ENGINE_DIR/STOCKFISH_VERSION"
echo "Đã cài: $VERSION"
echo "Vị trí: $BIN"
