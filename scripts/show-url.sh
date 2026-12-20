#!/usr/bin/env bash
# In URL Cloudflare Quick Tunnel hiện tại (ghi bởi scripts/quick-tunnel.sh).
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${PORT:-3000}"
URL_FILE="$ROOT_DIR/run/tunnel-url.txt"

if [[ ! -s "$URL_FILE" ]]; then
  echo "Chưa có URL Quick Tunnel. Hãy chạy: npm start" >&2
  exit 1
fi

URL="$(head -n 1 "$URL_FILE")"
echo "$URL"

HEALTH_URL="http://127.0.0.1:${PORT}/api/health"
if command -v curl >/dev/null 2>&1; then
  if curl -fsS --max-time 2 "$HEALTH_URL" >/dev/null 2>&1; then
    echo "Server đang chạy (cổng ${PORT})." >&2
  else
    echo "Lưu ý: server cục bộ chưa phản hồi trên cổng ${PORT}." >&2
  fi
fi
