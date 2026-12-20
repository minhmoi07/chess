#!/usr/bin/env bash
# Cài đặt một lần cho VPS: tải Stockfish, cài thư viện Node và build giao diện.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo "Lỗi: chưa có Node.js. Hãy cài Node.js 20 trở lên (khuyến nghị Node 22 LTS) rồi chạy lại." >&2
  exit 1
fi
NODE_MAJOR="$(node -p "Number(process.versions.node.split('.')[0])")"
if [[ "$NODE_MAJOR" -lt 20 ]]; then
  echo "Lỗi: cần Node.js 20 trở lên, hiện tại là $(node -v)." >&2
  exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "Lỗi: chưa có npm." >&2
  exit 1
fi

echo "==> 1/3 Tải Stockfish"
bash scripts/install-stockfish.sh

echo "==> 2/3 Cài thư viện Node"
if [[ -f package-lock.json ]]; then
  npm ci --no-audit --no-fund
else
  npm install --no-audit --no-fund
fi

echo "==> 3/3 Build giao diện"
npm run build

cat <<'EOF'

Xong! Các bước tiếp theo:
  1) Chạy server + Cloudflare Quick Tunnel:  npm start
  2) Lấy URL công khai:                       npm run url
     (URL cũng được lưu ở run/tunnel-url.txt và in ra trong log)
  3) Mở URL đó trên trình duyệt, bấm bánh răng để thêm AI LLM.

Tùy chọn: đặt TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID trong .env để nhận URL mỗi lần khởi động.
Mặc định server chỉ nghe tại 127.0.0.1:3000 (an toàn khi dùng tunnel).
EOF
