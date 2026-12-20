#!/usr/bin/env bash
# Chạy server Học Cờ + Cloudflare Quick Tunnel trong một tiến trình giám sát:
#   1) chạy server và chờ /api/health sẵn sàng
#   2) sau đó mở Cloudflare Quick Tunnel
#   3) tự khởi động lại server / tunnel nếu một bên dừng hoặc treo
# URL tunnel được in ra, ghi vào run/tunnel-url.txt (và gửi Telegram nếu cấu hình).
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [[ -f "$ROOT_DIR/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  . "$ROOT_DIR/.env"
  set +a
fi

NODE_BIN="${NODE_BIN:-node}"
HOST="${HOST:-127.0.0.1}"
PORT="${PORT:-3000}"
HEALTH_URL="http://127.0.0.1:${PORT}/api/health"
RUN_DIR="$ROOT_DIR/run"
SERVER_LOG="$RUN_DIR/server.log"
TUNNEL_LOG="$RUN_DIR/tunnel.log"
mkdir -p "$RUN_DIR"

if ! command -v "$NODE_BIN" >/dev/null 2>&1; then
  echo "[online] Không tìm thấy Node.js (${NODE_BIN})." >&2
  exit 1
fi

if [[ ! -f "$ROOT_DIR/dist/index.html" ]]; then
  echo "[online] Chưa có bản build giao diện, đang build..."
  if ! command -v npm >/dev/null 2>&1 || ! npm run build; then
    echo "[online] Build giao diện thất bại. Hãy chạy: npm run setup" >&2
    exit 1
  fi
fi

ENGINE_BIN="${STOCKFISH_PATH:-$ROOT_DIR/engine/stockfish}"
if [[ ! -x "$ENGINE_BIN" ]]; then
  echo "[online] Chưa có Stockfish, đang tải..."
  if ! bash "$ROOT_DIR/scripts/install-stockfish.sh"; then
    echo "[online] Không cài được Stockfish. Hãy chạy: npm run install:engine" >&2
    exit 1
  fi
fi

: > "$SERVER_LOG"
: > "$TUNNEL_LOG"

health_ok() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsS --max-time 2 "$HEALTH_URL" >/dev/null 2>&1
  else
    "$NODE_BIN" -e 'fetch(process.argv[1]).then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))' "$HEALTH_URL" >/dev/null 2>&1
  fi
}

SERVER_PID=""
TUNNEL_PID=""
STOPPING=0
HEALTH_FAILS=0
LAST_HEALTH_CHECK=0

start_server() {
  echo "[online] Khởi động server ${HOST}:${PORT}..."
  NODE_ENV=production HOST="$HOST" PORT="$PORT" "$NODE_BIN" server/index.js > >(tee -a "$SERVER_LOG") 2>&1 &
  SERVER_PID=$!
  HEALTH_FAILS=0
}

start_tunnel() {
  echo "[online] Mở Cloudflare Quick Tunnel..."
  bash "$ROOT_DIR/scripts/quick-tunnel.sh" > >(tee -a "$TUNNEL_LOG") 2>&1 &
  TUNNEL_PID=$!
}

wait_server_ready() {
  local attempts="${1:-120}"
  local i
  for ((i = 0; i < attempts; i++)); do
    if ! kill -0 "$SERVER_PID" 2>/dev/null; then
      return 1
    fi
    if health_ok; then
      echo "[online] Server đã sẵn sàng."
      return 0
    fi
    sleep 0.5
  done
  return 1
}

cleanup() {
  if [[ "$STOPPING" == "1" ]]; then
    return
  fi
  STOPPING=1
  echo "[online] Đang dừng server và tunnel..."
  if [[ -n "$TUNNEL_PID" ]]; then
    kill "$TUNNEL_PID" 2>/dev/null || true
  fi
  if [[ -n "$SERVER_PID" ]]; then
    kill "$SERVER_PID" 2>/dev/null || true
  fi
  local i alive
  for ((i = 0; i < 20; i++)); do
    alive=0
    if [[ -n "$TUNNEL_PID" ]] && kill -0 "$TUNNEL_PID" 2>/dev/null; then alive=1; fi
    if [[ -n "$SERVER_PID" ]] && kill -0 "$SERVER_PID" 2>/dev/null; then alive=1; fi
    if [[ "$alive" == "0" ]]; then
      break
    fi
    sleep 0.25
  done
  if [[ -n "$TUNNEL_PID" ]]; then kill -9 "$TUNNEL_PID" 2>/dev/null || true; fi
  if [[ -n "$SERVER_PID" ]]; then kill -9 "$SERVER_PID" 2>/dev/null || true; fi
  wait 2>/dev/null || true
}

trap cleanup EXIT
trap 'exit 0' INT TERM

# 1) Chạy tool trước và chờ sẵn sàng
start_server
if ! wait_server_ready 160; then
  echo "[online] Server không khởi động được. Xem log: $SERVER_LOG" >&2
  exit 1
fi

# 2) Sau đó mới kết nối Cloudflare Quick Tunnel
start_tunnel
echo "[online] Đang chạy. Xem URL tunnel bằng: npm run url (hoặc xem ${RUN_DIR}/tunnel-url.txt)."

# 3) Giám sát và tự khởi động lại
while :; do
  sleep 1
  now="$(date +%s)"

  if [[ -n "$SERVER_PID" ]] && ! kill -0 "$SERVER_PID" 2>/dev/null; then
    wait "$SERVER_PID" 2>/dev/null
    code=$?
    echo "[online] Server đã dừng (mã ${code}). Khởi động lại sau 2 giây..."
    SERVER_PID=""
    HEALTH_FAILS=0
    sleep 2
    start_server
    wait_server_ready 160 || true
    continue
  fi

  if [[ -n "$TUNNEL_PID" ]] && ! kill -0 "$TUNNEL_PID" 2>/dev/null; then
    wait "$TUNNEL_PID" 2>/dev/null
    code=$?
    echo "[online] Tunnel đã dừng (mã ${code}). Mở lại sau 5 giây..."
    TUNNEL_PID=""
    sleep 5
    start_tunnel
    continue
  fi

  # Kiểm tra sức khỏe server mỗi 10 giây; thất bại 2 lần liên tiếp thì khởi động lại
  if (( now - LAST_HEALTH_CHECK >= 10 )); then
    LAST_HEALTH_CHECK="$now"
    if health_ok; then
      HEALTH_FAILS=0
    else
      HEALTH_FAILS=$((HEALTH_FAILS + 1))
      if (( HEALTH_FAILS >= 2 )); then
        echo "[online] Server không phản hồi /api/health, đang khởi động lại..."
        kill "$SERVER_PID" 2>/dev/null || true
        sleep 1
        kill -9 "$SERVER_PID" 2>/dev/null || true
        wait "$SERVER_PID" 2>/dev/null || true
        SERVER_PID=""
        HEALTH_FAILS=0
        sleep 2
        start_server
        wait_server_ready 160 || true
        continue
      fi
    fi
  fi
done
