#!/usr/bin/env bash
# Mở Cloudflare Quick Tunnel tới server cục bộ và in URL công khai.
# - Tự tải cloudflared vào ./bin/cloudflared nếu máy chưa có (hoặc dùng bản trong PATH / CLOUDFLARED_BIN).
# - Ghi URL vào ./run/tunnel-url.txt.
# - Tùy chọn: đặt TELEGRAM_BOT_TOKEN và TELEGRAM_CHAT_ID để gửi URL qua Telegram mỗi khi tunnel mở.
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [[ -f "$ROOT_DIR/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  . "$ROOT_DIR/.env"
  set +a
fi

PORT="${PORT:-3000}"
TARGET="${TUNNEL_TARGET_URL:-http://127.0.0.1:${PORT}}"
PROTOCOL="${TUNNEL_PROTOCOL:-http2}"
RUN_DIR="$ROOT_DIR/run"
URL_FILE="$RUN_DIR/tunnel-url.txt"
mkdir -p "$RUN_DIR"
rm -f "$URL_FILE"

download() {
  local url="$1" dest="$2"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --retry 3 --retry-delay 2 --connect-timeout 20 -o "$dest" "$url"
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O "$dest" "$url"
  else
    echo "[tunnel] Cần curl hoặc wget để tải cloudflared." >&2
    return 1
  fi
}

ensure_cloudflared() {
  if [[ -n "${CLOUDFLARED_BIN:-}" ]]; then
    if [[ ! -x "$CLOUDFLARED_BIN" ]]; then
      echo "[tunnel] CLOUDFLARED_BIN không chạy được: $CLOUDFLARED_BIN" >&2
      return 1
    fi
    printf '%s\n' "$CLOUDFLARED_BIN"
    return 0
  fi

  if command -v cloudflared >/dev/null 2>&1; then
    command -v cloudflared
    return 0
  fi

  local bin="$ROOT_DIR/bin/cloudflared"
  if [[ -x "$bin" ]]; then
    printf '%s\n' "$bin"
    return 0
  fi

  local asset
  case "$(uname -s)/$(uname -m)" in
    Linux/x86_64|Linux/amd64) asset="cloudflared-linux-amd64" ;;
    Linux/aarch64|Linux/arm64) asset="cloudflared-linux-arm64" ;;
    Linux/armv7l|Linux/arm) asset="cloudflared-linux-arm" ;;
    *)
      echo "[tunnel] Chưa hỗ trợ tải cloudflared cho $(uname -s)/$(uname -m). Hãy cài cloudflared thủ công hoặc đặt CLOUDFLARED_BIN." >&2
      return 1
      ;;
  esac

  mkdir -p "$ROOT_DIR/bin"
  echo "[tunnel] Chưa có cloudflared, đang tải bản chính thức (${asset})..." >&2
  if ! download "https://github.com/cloudflare/cloudflared/releases/latest/download/${asset}" "$bin.tmp"; then
    rm -f "$bin.tmp"
    echo "[tunnel] Tải cloudflared thất bại. Kiểm tra mạng rồi thử lại." >&2
    return 1
  fi
  chmod 755 "$bin.tmp"
  mv -f "$bin.tmp" "$bin"
  printf '%s\n' "$bin"
}

notify_url() {
  local url="$1"
  if [[ -z "${TELEGRAM_BOT_TOKEN:-}" || -z "${TELEGRAM_CHAT_ID:-}" ]]; then
    return 0
  fi
  if ! command -v curl >/dev/null 2>&1; then
    echo "[tunnel] Có cấu hình Telegram nhưng thiếu curl để gửi thông báo." >&2
    return 0
  fi
  if curl -fsS --max-time 15 "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage" \
    --data-urlencode "chat_id=${TELEGRAM_CHAT_ID}" \
    --data-urlencode "text=♟️ Học Cờ đã online: ${url}" >/dev/null 2>&1; then
    echo "[tunnel] Đã gửi URL qua Telegram."
  else
    echo "[tunnel] Không gửi được thông báo Telegram (kiểm tra token / chat id / mạng)." >&2
  fi
}

CLOUDFLARED="$(ensure_cloudflared)" || exit 1

echo "[tunnel] Mở Cloudflare Quick Tunnel tới ${TARGET} (giao thức ${PROTOCOL})"

TUNNEL_PID=""
cleanup() {
  if [[ -n "${TUNNEL_PID:-}" ]] && kill -0 "$TUNNEL_PID" 2>/dev/null; then
    kill "$TUNNEL_PID" 2>/dev/null || true
    wait "$TUNNEL_PID" 2>/dev/null || true
  fi
  rm -f "$URL_FILE" "$URL_FILE.tmp"
}
trap cleanup EXIT
trap 'exit 0' INT TERM

coproc CF { exec "$CLOUDFLARED" tunnel --no-autoupdate --protocol "$PROTOCOL" --url "$TARGET" 2>&1; }
TUNNEL_PID="$CF_PID"

public_url=""
while IFS= read -r line <&"${CF[0]}"; do
  printf '%s\n' "$line"
  if [[ -z "$public_url" && "$line" =~ (https://[a-zA-Z0-9-]+\.trycloudflare\.com) ]]; then
    public_url="${BASH_REMATCH[1]}"
    printf '%s\n' "$public_url" > "$URL_FILE.tmp"
    mv -f "$URL_FILE.tmp" "$URL_FILE"
    echo ""
    echo "[tunnel] URL công khai: ${public_url}"
    echo ""
    notify_url "$public_url"
  fi
done

wait "$TUNNEL_PID"
status=$?
if [[ -z "$public_url" ]]; then
  echo "[tunnel] cloudflared đã dừng trước khi tạo được URL (mã ${status})." >&2
else
  echo "[tunnel] cloudflared đã dừng (mã ${status})." >&2
fi
exit "$status"
