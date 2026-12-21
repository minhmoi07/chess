# Học Cờ — luyện cờ với Stockfish và AI huấn luyện viên

Công cụ học cờ vua tự triển khai trên VPS: chơi với Stockfish, tự động phân tích toàn bộ ván đấu khi kết thúc (hoặc dán / tải lên PGN), rồi để AI giải thích nước đi bằng tiếng Việt dựa **hoàn toàn** trên số liệu của Stockfish.

- **Stockfish quyết định tất cả**: phân loại nước đi (`Tốt nhất`, `Xuất sắc`, `Tốt`, `Không chính xác`, `Sai lầm`, `Sai nghiêm trọng`), điểm số, độ chính xác và nước tốt nhất đều do Stockfish tính. AI không được phép tự đánh giá lại hay đổi nhãn.
- **AI gọi trực tiếp từ trình duyệt**: endpoint, model ID và API key (nếu có) chỉ nằm trong `localStorage` của máy bạn. Server chỉ chạy Stockfish, không có API trung chuyển LLM và không bao giờ thấy API key.
- **Giao diện tiếng Việt, gọn nhẹ**: phông Nunito, bộ quân Staunty, ít màu, ít chữ, dùng tốt trên máy tính lẫn điện thoại.

## Tính năng

- **Chơi với Stockfish**: 6 cấp độ cố định (Mới chơi → Rất mạnh), chọn cầm Trắng / Đen / Ngẫu nhiên, kéo thả hoặc bấm chọn quân, phong cấp, lật bàn cờ, xin thua. Ván kết thúc (chiếu hết, hòa, đầu hàng…) sẽ tự động chuyển sang phần Phân tích.
- **Phân tích ván đấu**: mỗi nước đi được Stockfish tính với MultiPV 3; phân loại theo mức giảm xác suất thắng và việc có trùng nước tốt nhất hay không. Có thanh đánh giá, danh sách nước đi kèm biểu tượng kiểu chess.com cạnh mỗi nước (★ tốt nhất · !! xuất sắc · ✓ tốt · ?! không chính xác · ! sai lầm · !! sai nghiêm trọng), độ chính xác hai bên, thẻ huấn luyện viên và biến chính. Mũi tên xanh trên bàn cờ chỉ rõ nước Stockfish đề xuất (hoặc nước tốt nhất khi thử biến).
- **Xem lại & thử biến**: bấm vào nước đi hoặc dùng phím ← → Home End; thử nước khác ngay trên bàn cờ để xem Stockfish phân tích trực tiếp, rồi quay lại ván.
- **Nhập PGN**: dán trực tiếp hoặc kéo thả / chọn tệp `.pgn`, chọn độ sâu 12 / 14 / 16, hỗ trợ PGN có `SetUp`/`FEN`.
- **AI giải thích**: nút “AI giải thích nước này” gửi cho LLM đúng dữ liệu Stockfish của nước đang xem (nhãn, điểm trước/sau, nước tốt nhất, biến chính, phản đòn tốt nhất) và yêu cầu chỉ diễn giải, không tự đánh giá.

## Yêu cầu

- VPS Linux (x86_64 hoặc arm64), **Node.js ≥ 20** (khuyến nghị Node 22 LTS), `curl` hoặc `wget`, `tar`.
- Cấu hình khuyến nghị: 4 CPU / 8 GB RAM (mặc định 2 worker × 2 luồng, 384 MB hash mỗi worker). Máy 2 CPU vẫn chạy tốt.
- Dung lượng trống khoảng 1 GB (Stockfish ~100 MB + `node_modules`).

## Cài đặt nhanh trên VPS

```bash
# 1. Đưa mã nguồn lên VPS (git clone hoặc scp/rsync), rồi vào thư mục dự án
cd /opt/chess

# 2. Cài một lần: tải Stockfish + cài thư viện + build giao diện
npm run setup

# 3. Chạy server + Cloudflare Quick Tunnel (tự động)
npm start
# Server lắng nghe 127.0.0.1:3000, sau khi sẵn sàng sẽ tự mở Quick Tunnel
# và in URL dạng https://....trycloudflare.com. Xem lại URL: npm run url
```

`npm run setup` lần lượt:

1. Chạy `scripts/install-stockfish.sh`: tải bản phát hành chính thức `sf_19` từ GitHub (bản `universal` tự chọn CPU) về `engine/stockfish`.
2. Cài thư viện Node (`npm ci`).
3. Build giao diện vào `dist/`.

Có thể chạy riêng lẻ:

```bash
npm run install:engine   # chỉ tải / cài lại Stockfish (FORCE=1 để tải lại)
npm run build            # chỉ build lại giao diện
npm test                 # chạy bộ kiểm thử
```

Nếu muốn dùng sẵn một bản Stockfish khác:

```bash
STOCKFISH_PATH=/duong/dan/stockfish npm start
# hoặc tải từ URL khác:
STOCKFISH_URL="https://.../stockfish.tar.gz" FORCE=1 npm run install:engine
```

Khi khởi động, log sẽ báo:

```
[engine] Stockfish 19 sẵn sàng · 2 worker × 2 thread · hash 384 MB
[server] Đang chạy tại http://127.0.0.1:3000
[online] Server đã sẵn sàng.
[online] Mở Cloudflare Quick Tunnel...
[tunnel] URL công khai: https://....trycloudflare.com
```

## Cloudflare Quick Tunnel tự động

Server mặc định chỉ nghe `127.0.0.1:3000` (không lộ trực tiếp ra Internet). Khi chạy `npm start`, script `scripts/start-online.sh` sẽ:

1. Chạy server và chờ `/api/health` sẵn sàng (Stockfish đã nạp).
2. Tự tải `cloudflared` chính thức vào `bin/cloudflared` nếu máy chưa có (Linux x86_64 / arm64), rồi mở **Cloudflare Quick Tunnel** tới `http://127.0.0.1:3000`.
3. Tự khởi động lại server hoặc tunnel nếu một bên dừng/treo (giữ nguyên URL tunnel khi chỉ server khởi động lại).
4. Ghi URL công khai vào `run/tunnel-url.txt` và in ra log.

Lấy URL hiện tại bằng một trong các cách:

```bash
npm run url                          # in URL trong run/tunnel-url.txt
cat run/tunnel-url.txt
sudo journalctl -u co-vua-hoc -b | grep 'URL công khai'   # nếu chạy bằng systemd
```

> **Lưu ý quan trọng:** Quick Tunnel dùng tên miền ngẫu nhiên `https://....trycloudflare.com` và **URL sẽ đổi mỗi lần khởi động lại VPS / mở lại tunnel**. Vì VPS của bạn hay bật tắt, nên cấu hình Telegram để nhận URL mới mỗi lần khởi động:

```bash
cp .env.example .env
nano .env
# Thêm:
# TELEGRAM_BOT_TOKEN=123456:ABC...
# TELEGRAM_CHAT_ID=123456789
```

Khi có 2 biến này, mỗi lần tunnel mở xong script tự gửi tin nhắn `♟️ Học Cờ đã online: <URL>` qua Telegram (tạo bot với @BotFather, lấy chat id của bạn rồi nhắn thử cho bot một tin). Muốn URL cố định thì dùng Cloudflare Named Tunnel (cần tên miền riêng) thay cho Quick Tunnel.

Tệp `.env` (không commit lên git) cũng dùng để đổi `PORT`, `ENGINE_*`, `TUNNEL_PROTOCOL`… xem `.env.example`.

> Tunnel HTTPS giúp trình duyệt gọi được các endpoint AI HTTPS. Nếu endpoint AI của bạn là `http://...` (ví dụ Ollama trên máy bạn), trang HTTPS sẽ chặn vì mixed content — hãy dùng endpoint HTTPS hoặc mở app qua `http://127.0.0.1:3000` bằng SSH tunnel bên dưới.

### Chỉ dùng SSH tunnel (không cần Quick Tunnel)

Chạy riêng server bằng `npm run start:server` (không mở Cloudflare), rồi từ máy bạn:

```bash
ssh -N -L 3000:127.0.0.1:3000 user@dia-chi-vps
```

Sau đó mở `http://127.0.0.1:3000`. Cổng 3000 trên máy bạn sẽ được chuyển tới server trên VPS.

## Cấu hình AI huấn luyện viên

1. Bấm biểu tượng bánh răng ở góc trên bên phải.
2. Nhập:
   - **Endpoint API**: endpoint tương thích OpenAI, ví dụ `https://api.openai.com/v1` hoặc `https://api.openai.com/v1/chat/completions`. Nếu chỉ nhập base URL, ứng dụng tự thêm `/chat/completions`.
   - **Model ID**: ví dụ `gpt-4o-mini`, `google/gemini-2.5-flash`… Nút làm mới bên cạnh có thể tải danh sách model từ `/models` nếu nhà cung cấp hỗ trợ.
   - **API Key** (có thể để trống với endpoint nội bộ).
3. Bấm **Lưu**. Cấu hình chỉ được ghi vào `localStorage` của trình duyệt; không gửi lên server của ứng dụng.

Lưu ý:

- Cuộc gọi do **trình duyệt của bạn** thực hiện trực tiếp tới endpoint AI. Nhà cung cấp AI cần cho phép **CORS** từ origin của trang. Nếu bị chặn, ứng dụng sẽ báo lỗi kèm gợi ý kiểm tra URL / CORS.
- Không nên dùng khóa API dùng chung nhạy cảm trên máy công cộng; ai mở được trang (nếu không có lớp bảo vệ của tunnel) cũng có thể dùng phiên trình duyệt của họ với khóa riêng của họ mà thôi.
- Muốn xóa cấu hình: mở Cài đặt → **Xóa cấu hình**.

## Cách sử dụng nhanh

- **Chơi**: chọn tab `Chơi` → `Ván mới` → chọn màu quân và cấp độ → `Bắt đầu`. Kéo quân hoặc bấm quân rồi bấm ô đích. Khi ván kết thúc, ứng dụng tự chuyển sang `Phân tích`.
- **Phân tích**: bấm chấm tròn / nước đi trong danh sách hoặc dùng phím `←`, `→`, `Home`, `End`. Nút mũi tên hai chiều để lật bàn.
- **Thử biến**: khi đang xem một thế cờ, đi một nước bất kỳ trên bàn để Stockfish phân tích trực tiếp; bấm `Quay lại ván` để trở về ván gốc.
- **Nhập PGN**: trong tab `Phân tích`, bấm biểu tượng tờ giấy có dấu cộng → dán PGN hoặc kéo thả tệp `.pgn` → chọn độ sâu → `Phân tích bằng Stockfish`.
- **AI giải thích**: chọn một nước đã được phân tích → bấm `AI giải thích nước này` (hoặc `Kết nối AI để giải thích` nếu chưa cấu hình).

## Cấu hình server (biến môi trường)

| Biến | Mặc định | Ý nghĩa |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Địa chỉ lắng nghe. Giữ `127.0.0.1` khi dùng tunnel/reverse proxy. |
| `PORT` | `3000` | Cổng HTTP/WebSocket. |
| `ENGINE_WORKERS` | `2` | Số tiến trình Stockfish chạy song song (1–4). |
| `ENGINE_THREADS` | `floor(số CPU / workers)` | Số luồng mỗi Stockfish. VPS 4 CPU, 2 worker → 2 luồng. |
| `ENGINE_HASH_MB` | `384` | Bộ nhớ hash mỗi worker (MB). |
| `STOCKFISH_PATH` | `engine/stockfish` | Đường dẫn binary Stockfish. |
| `MAX_REVIEW_PLIES` | `200` | Số nước rưỡi tối đa mỗi ván khi phân tích (10–400). |
| `MAX_CONNECTIONS` | `40` | Số kết nối WebSocket tối đa. |
| `TUNNEL_PROTOCOL` | `http2` | Giao thức cloudflared (`http2` bền qua NAT/tường lửa; đổi `quic` nếu muốn). |
| `CLOUDFLARED_BIN` | `bin/cloudflared` hoặc trong `PATH` | Đường dẫn binary cloudflared tự chọn. |
| `TUNNEL_TARGET_URL` | `http://127.0.0.1:$PORT` | Địa chỉ cục bộ mà tunnel trỏ tới. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | (trống) | Nếu đặt, gửi URL Quick Tunnel mới qua Telegram mỗi lần tunnel mở. |
| `NODE_BIN` | `node` | Đường dẫn Node.js nếu systemd không tìm thấy (ví dụ Node cài bằng nvm). |

Các biến có thể đặt trực tiếp khi chạy hoặc trong tệp `.env` ở thư mục dự án (xem `.env.example`; `scripts/start-online.sh` tự nạp).

Với VPS 4 CPU / 8 GB RAM, mặc định (2 worker × 2 luồng, 384 MB hash) là cân bằng tốt. Có thể tăng `ENGINE_HASH_MB=512` nếu muốn phân tích sâu ổn định hơn.

## Chạy nền tự động khi VPS bật (systemd)

Một service duy nhất vừa chạy server vừa mở Cloudflare Quick Tunnel, được bật cùng hệ thống và tự khởi động lại khi lỗi. Mẫu unit có sẵn tại `deploy/co-vua-hoc.service`:

```bash
sudo useradd -r -s /usr/sbin/nologin chess 2>/dev/null || true
sudo mkdir -p /opt/chess
sudo cp -r . /opt/chess          # hoặc clone thẳng vào /opt/chess
sudo chown -R chess:chess /opt/chess
cd /opt/chess && sudo -u chess npm run setup
# (tùy chọn) cấu hình Telegram nhận URL mỗi lần khởi động:
sudo -u chess cp .env.example .env && sudo -u chess nano .env

sudo cp deploy/co-vua-hoc.service /etc/systemd/system/co-vua-hoc.service
# Sửa User, WorkingDirectory nếu bạn đặt dự án ở chỗ khác /opt/chess
# Nếu Node cài bằng nvm hoặc không nằm trong PATH của systemd, thêm Environment=PATH=... hoặc NODE_BIN trong .env
sudo nano /etc/systemd/system/co-vua-hoc.service

sudo systemctl daemon-reload
sudo systemctl enable --now co-vua-hoc
sudo systemctl status co-vua-hoc
sudo journalctl -u co-vua-hoc -f     # xem log server + URL tunnel
```

Unit đã đặt `Restart=always`, `RestartSec=5`, `StartLimitIntervalSec=0` nên khi VPS bật lại hoặc tiến trình chết, hệ thống sẽ tự chạy lại; bên trong, `scripts/start-online.sh` cũng tự hồi sinh riêng server/tunnel. Sau mỗi lần VPS khởi động lại, lấy URL mới bằng:

```bash
cd /opt/chess && npm run url
sudo journalctl -u co-vua-hoc -b | grep 'URL công khai'
# hoặc xem tin nhắn Telegram nếu đã cấu hình
```

## Phát triển

```bash
npm run dev        # server (cổng 3000) + Vite (cổng 5173, proxy /api và /ws)
npm run dev:server
npm run dev:web
npm test
npm run build
npm start           # production: server + Cloudflare Quick Tunnel (tự khởi động lại)
npm run start:server  # chỉ chạy server (không mở tunnel)
npm run url         # in URL Quick Tunnel hiện tại
```

Cấu trúc chính:

```
server/
  index.js              HTTP + WebSocket, phục vụ giao diện đã build
  config.js             biến môi trường, 6 cấp độ chơi, giới hạn
  engine/pool.js        pool Stockfish, hàng đợi ưu tiên, hủy tác vụ, tự hồi sinh
  engine/uci.js         đọc/ghi giao thức UCI
  review/classify.js    phân loại nước đi & độ chính xác chỉ từ Stockfish
  review/review.js      đọc PGN, chạy phân tích từng thế cờ, tổng kết
src/
  App.tsx               điều phối Chơi / Phân tích / Cài đặt
  components/           bàn cờ, danh sách nước, thẻ huấn luyện viên, modal…
  hooks/                kết nối engine, health, phiên phân tích
  lib/                  kiểu dữ liệu, WebSocket client, prompt & client LLM
scripts/
  install-stockfish.sh  tải Stockfish chính thức
  setup.sh              cài một lệnh
  start-online.sh       giám sát server + Cloudflare Quick Tunnel
  quick-tunnel.sh       tải cloudflared (nếu cần), mở Quick Tunnel, ghi URL, báo Telegram
  show-url.sh           in URL hiện tại
deploy/                 unit systemd mẫu
tests/                  kiểm thử đơn vị (Vitest)
bin/, run/              cloudflared tự tải, log & tunnel-url.txt (không commit)
```

### Giao thức ngắn gọn

- REST: chỉ có `GET /api/health`. Không có endpoint nào chuyển tiếp yêu cầu tới LLM.
- WebSocket `/ws` (JSON):
  - Client → server: `play {id, fen, level}`, `analyze {id, fen, depth, multipv, movetimeMs}`, `review {id, pgn, depth}`, `cancel {id}`, `ping`.
  - Server → client: `ready`, `bestmove`, `analysis`, `analysisDone`, `reviewStart`, `reviewMove`, `reviewSummary`, `reviewDone`, `error`, `pong`.
- Cấp độ chơi do server quy định cố định; client chỉ gửi số cấp 1–6.

### Cách phân loại nước đi

1. Stockfish phân tích thế cờ trước và sau nước đi (MultiPV 3).
2. Đổi điểm về cùng góc nhìn người đi, tính `win%` theo đường logistic (`50 + 50·(2/(1+e^(−0.00368208·cp)) − 1)`), rồi tính mức giảm `winDrop`.
3. Trùng nước đầu tiên của Stockfish → `Tốt nhất` (độ chính xác 100%). Nếu không:
   - bỏ lỡ chiếu hết bắt buộc → `Sai lầm` nếu vẫn thắng ≥ 85%, còn lại `Sai nghiêm trọng`;
   - thế cờ đã thua hoàn toàn → `Tốt`;
   - `winDrop < 2` → `Xuất sắc`; `< 5` → `Tốt`; `< 10` → `Không chính xác`; `< 20` → `Sai lầm`; còn lại → `Sai nghiêm trọng`.
4. Độ chính xác mỗi nước: `103.1668·e^(−0.04354·winDrop) − 3.1669`, kẹp trong `[0, 100]`; độ chính xác cả ván là trung bình cộng các nước.

## Xử lý sự cố

- **“Stockfish chưa sẵn sàng trên máy chủ”**: chạy `npm run install:engine` rồi khởi động lại server. Kiểm tra `engine/stockfish` tồn tại và chạy được (`engine/stockfish` rồi gõ `uci`).
- **Cổng 3000 đang được dùng**: đặt `PORT=3001` khi chạy, và mở tunnel tới cổng tương ứng.
- **AI báo “Không gọi được endpoint từ trình duyệt”**: kiểm tra URL đầy đủ, kết nối mạng, CORS của nhà cung cấp, và với trang HTTPS thì endpoint cũng phải là HTTPS.
- **AI báo 401/403**: API key sai hoặc thiếu quyền. **404**: sai endpoint hoặc Model ID.
- **PGN quá dài / quá nhiều nước**: giới hạn mặc định 200 nước rưỡi mỗi ván; có thể tăng `MAX_REVIEW_PLIES` (tối đa 400).
- **Tải model thất bại**: một số nhà cung cấp không hỗ trợ `GET /models`; hãy tự nhập Model ID.
- **Chưa có URL Quick Tunnel / `npm run url` báo chưa có**: xem log `journalctl -u co-vua-hoc -f` (hoặc `run/tunnel.log`). Lần đầu cần mạng để tải `cloudflared` (~40 MB) vào `bin/cloudflared`; nếu tải thất bại, kiểm tra mạng rồi chạy lại hoặc cài `cloudflared` thủ công và đặt `CLOUDFLARED_BIN`.
- **Tunnel mở nhưng không vào được**: thử `TUNNEL_PROTOCOL=quic` trong `.env` (hoặc ngược lại về `http2` nếu đang để `quic`); kiểm tra `curl -I https://<url>` và log cloudflared.
- **URL thay đổi sau khi VPS khởi động lại**: đúng với Quick Tunnel (tên miền ngẫu nhiên). Cấu hình Telegram trong `.env` để nhận URL mới, hoặc dùng Named Tunnel nếu cần tên miền cố định.
- **VPS tự tắt / khởi động lại liên tục**: bật service `sudo systemctl enable co-vua-hoc` (service đã có `Restart=always` và `StartLimitIntervalSec=0`); kiểm tra `systemctl is-enabled co-vua-hoc`, `systemctl is-active co-vua-hoc`.

## Giấy phép & ghi công

Xem `THIRD_PARTY_NOTICES.md`. Tóm tắt: Stockfish (GPL-3.0-or-later, tải riêng khi cài đặt), bộ quân Staunty của sadsnake1 (CC BY-NC-SA 4.0, không dùng cho mục đích thương mại), phông Nunito (SIL OFL 1.1), Lucide Icons (ISC), chess.js (BSD-2-Clause), React / Express / ws / Vite (MIT).
