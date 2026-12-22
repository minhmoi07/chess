# Học Cờ — luyện cờ với Stockfish và AI huấn luyện viên

Công cụ học cờ vua tự triển khai trên VPS: chơi với Stockfish, tự động phân tích toàn bộ ván đấu khi kết thúc (hoặc dán / tải lên PGN), rồi để AI giải thích nước đi bằng tiếng Việt dựa **hoàn toàn** trên số liệu của Stockfish.

- **Stockfish 19 + WintrChess + Accuracy Lichess**: Stockfish 19 tính điểm, nước tốt nhất, biến chính, WDL; thư viện **WintrChess 1.2.12** quyết định nhãn phân loại nước đi; Accuracy và biểu đồ dùng công thức Lichess. AI chỉ diễn giải dữ liệu đó, không được phép đổi nhãn hay tự đánh giá lại.
- **AI gọi trực tiếp từ trình duyệt**: endpoint, model ID và API key (nếu có) chỉ nằm trong `localStorage` của máy bạn. Server chỉ chạy Stockfish, không có API trung chuyển LLM và không bao giờ thấy API key.
- **Giao diện tiếng Việt, gọn nhẹ**: phông Nunito, bộ quân Staunty, bảng phân tích chuyên nghiệp, có biểu đồ đánh giá, mũi tên gợi ý, hiệu ứng trượt quân và bố cục tốt trên máy tính lẫn điện thoại.

## Tính năng

- **Chơi với Stockfish**: 6 cấp độ cố định (Mới chơi → Rất mạnh), chọn cầm Trắng / Đen / Ngẫu nhiên, kéo thả hoặc bấm chọn quân, phong cấp, lật bàn cờ, xin thua. Ván kết thúc (chiếu hết, hòa, đầu hàng…) sẽ tự động chuyển sang phần Phân tích.
- **Phân tích ván đấu chuyên sâu**:
  - Phân tích từng thế cờ bằng Stockfish 19, MultiPV 3, có thể chọn độ sâu 12 / 14 / 16; kết quả hiện dần theo tiến độ và có thể hủy giữa chừng.
  - **11 nhãn nước đi do WintrChess quyết định** với bộ biểu tượng SVG Lucide và hệ màu thống nhất trên bàn cờ, danh sách nước, bảng thống kê, tooltip và thẻ chi tiết: `Đỉnh cao` (Brilliant), `Tuyệt vời` (Great), `Tốt nhất` (Best), `Xuất sắc` (Excellent), `Tốt` (Good), `Lý thuyết` (Book), `Bắt buộc` (Forced), `Không chính xác` (Inaccuracy), `Sai lầm` (Mistake), `Bỏ lỡ` (Miss), `Sai nghiêm trọng` (Blunder).
  - **Bảng tổng kết hai bên**: độ chính xác Trắng / Đen kèm phân rã thành phần (trung bình có trọng số theo biến động và trung bình điều hòa), bảng đếm đủ 11 nhãn cho từng bên, khoảnh khắc đáng chú ý nhất.
  - **Biểu đồ đánh giá tương tác**: đường xác suất thắng của Trắng theo từng nước, rê chuột xem tooltip (nước đi, nhãn, điểm), bấm hoặc dùng phím `←` `→` `Home` `End` để đồng bộ bàn cờ. Có thể chọn lựa chọn ẩn/hiện mũi tên gợi ý.
  - **Mũi tên gợi ý của Stockfish**: mũi tên cong màu xanh trong mờ, đầu nhọn cân đối, tự tính đúng tọa độ khi lật bàn, có hiệu ứng xuất hiện/biến mất và không chồng mũi tên cũ.
  - **Hiệu ứng trượt quân**: 180–220 ms (mặc định 200 ms, cấu hình trong Cài đặt), easing tự nhiên, không nhấp nháy/trùng quân; hỗ trợ đi tới, xem lại lùi, nhập thành (vua + xe), ăn quân, bắt tốt qua đường, phong cấp; tự tắt khi hệ điều hành bật giảm chuyển động (`prefers-reduced-motion`).
  - **Thẻ huấn luyện viên**: nhãn, giải thích ngắn, điểm trước/sau, mức giảm lợi thế (Expected Points), độ chính xác nước đi, nước Stockfish đề xuất, biến chính, đối thủ đáp tốt nhất và khu vực AI giải thích.
- **Xem lại & thử biến**: bấm vào nước đi hoặc dùng phím `←`, `→`, `Home`, `End`; phát lại tự động với tốc độ 0.75× / 1× / 1.5× / 2×; thử nước khác ngay trên bàn cờ để Stockfish phân tích trực tiếp, rồi quay lại ván.
- **Nhập PGN**: dán trực tiếp hoặc kéo thả / chọn tệp `.pgn`, hỗ trợ PGN có `SetUp`/`FEN`, chiếu hết, phong cấp, nhập thành, bắt tốt qua đường.
- **Cài đặt bàn cờ & AI tách biệt**: bật/tắt mũi tên, bật/tắt hiệu ứng trượt quân, thời gian trượt, tốc độ phát lại được lưu ngay cả khi bạn không cấu hình AI. Cấu hình AI (endpoint, model ID, API key) là tùy chọn và chỉ lưu trong trình duyệt.
- **Hiệu năng & ổn định**: cache LRU kết quả phân tích theo định danh Stockfish + cấu hình tìm kiếm, chạy nền theo lô có giới hạn song song, hủy/tải lại an toàn, timeout và tự phục hồi worker.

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

API `/api/health` trả về tên engine, tác giả, tên file NNUE, số worker/thread/hash, hàng đợi và thống kê cache.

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

## Cấu hình AI huấn luyện viên & bàn cờ

1. Bấm biểu tượng bánh răng ở góc trên bên phải (nút **Cài đặt**).
2. Phần **AI (tùy chọn)**:
   - **Endpoint API**: endpoint tương thích OpenAI, ví dụ `https://api.openai.com/v1` hoặc `https://api.openai.com/v1/chat/completions`. Nếu chỉ nhập base URL, ứng dụng tự thêm `/chat/completions`.
   - **Model ID**: ví dụ `gpt-4o-mini`, `google/gemini-2.5-flash`… Nút làm mới bên cạnh có thể tải danh sách model từ `/models` nếu nhà cung cấp hỗ trợ.
   - **API Key** (có thể để trống với endpoint nội bộ).
3. Phần **Bàn cờ & hiệu ứng** (luôn lưu được, không cần cấu hình AI):
   - **Mũi tên gợi ý của Stockfish**: bật/tắt mũi tên xanh trên bàn cờ.
   - **Hiệu ứng di chuyển quân**: bật/tắt trượt quân và đặt thời gian 180–220 ms.
   - **Tốc độ phát lại tự động**: 0.75× / 1× / 1.5× / 2×.
4. Bấm **Lưu**. Cấu hình AI chỉ được ghi vào `localStorage` của trình duyệt; không gửi lên server của ứng dụng.

Lưu ý:

- Cuộc gọi AI do **trình duyệt của bạn** thực hiện trực tiếp tới endpoint AI. Nhà cung cấp AI cần cho phép **CORS** từ origin của trang. Nếu bị chặn, ứng dụng sẽ báo lỗi kèm gợi ý kiểm tra URL / CORS.
- Không nên dùng khóa API dùng chung nhạy cảm trên máy công cộng; ai mở được trang (nếu không có lớp bảo vệ của tunnel) cũng có thể dùng phiên trình duyệt của họ với khóa riêng của họ mà thôi.
- Muốn xóa cấu hình AI: mở Cài đặt → **Xóa cấu hình**. Tùy chọn bàn cờ vẫn được giữ riêng.

## Cách sử dụng nhanh

- **Chơi**: chọn tab `Chơi` → `Ván mới` → chọn màu quân và cấp độ → `Bắt đầu`. Kéo quân hoặc bấm quân rồi bấm ô đích. Khi ván kết thúc, ứng dụng tự chuyển sang `Phân tích`.
- **Phân tích**: bấm chấm tròn / nước đi trong danh sách, bấm trên biểu đồ đánh giá hoặc dùng phím `←`, `→`, `Home`, `End`. Khi biểu đồ đang được focus, các phím mũi tên điều khiển riêng biểu đồ. Nút mũi tên hai chiều để lật bàn.
- **Phát lại**: nút ▶ trong thanh công cụ dưới bàn cờ; đổi tốc độ bằng ô chọn bên cạnh; nút ⏸ dừng phát lại.
- **Thử biến**: khi đang xem một thế cờ, đi một nước bất kỳ trên bàn để Stockfish phân tích trực tiếp; bấm `Quay lại ván` để trở về ván gốc.
- **Nhập PGN**: trong tab `Phân tích`, bấm biểu tượng tờ giấy có dấu cộng → dán PGN hoặc kéo thả tệp `.pgn` → chọn độ sâu → `Phân tích bằng Stockfish`.
- **AI giải thích**: chọn một nước đã được phân tích → bấm `AI giải thích` (hoặc `Kết nối AI để giải thích` nếu chưa cấu hình).

## Cấu hình server (biến môi trường)

| Biến | Mặc định | Ý nghĩa |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Địa chỉ lắng nghe. Giữ `127.0.0.1` khi dùng tunnel/reverse proxy. |
| `PORT` | `3000` | Cổng HTTP/WebSocket. |
| `ENGINE_WORKERS` | `2` | Số tiến trình Stockfish chạy song song (1–4). |
| `ENGINE_THREADS` | `floor(số CPU / workers)` | Số luồng mỗi Stockfish. VPS 4 CPU, 2 worker → 2 luồng. |
| `ENGINE_HASH_MB` | `384` | Bộ nhớ hash mỗi worker (MB, 16–4096). |
| `ENGINE_CACHE_ENTRIES` | `2000` | Số kết quả phân tích tối đa trong cache LRU (100–20000). |
| `ENGINE_TIMEOUT_EXTRA_MS` | `8000` | Thời gian chờ thêm ngoài `movetimeMs` trước khi watchdog dừng search (1000–30000). |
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

## Hệ thống phân tích ván đấu

### 1. Tích hợp Stockfish 19

- Server chạy binary chính thức Stockfish 19 (`id name Stockfish 19`, NNUE `nn-1a298aa575a0.nnue` khi cài bằng `npm run install:engine`).
- Mỗi worker gửi `uci`, đọc `id name`, `id author`, các dòng `option name ...`, `info string NNUE evaluation using ...`, rồi cấu hình `Threads`, `Hash`, `MultiPV`, `Skill Level`, `UCI_ShowWDL true`.
- Parser UCI đọc `score cp/mate` (bỏ qua `lowerbound`/`upperbound`), `wdl` (win/draw/loss trên 1000), `depth`, `multipv`, `nodes`, `nps`, `pv`; dòng `info string` không bao giờ bị nhầm thành điểm. Khi kết thúc, dòng của `bestmove` luôn được đưa lên MultiPV 1 và đánh số lại liên tục; dòng nông hơn đến muộn không ghi đè dòng sâu hơn.
- **Điểm luôn được chuẩn hóa theo góc nhìn bên đi trước (side-to-move)**: `+` = tốt cho bên sắp đi. Khi ghép hai thế cờ trước/sau một nước, điểm sau được đảo dấu để cùng góc nhìn người vừa đi (`evalBefore`, `evalAfter`), rồi đảo tiếp nếu cần để ra góc nhìn Trắng (`evalWhiteBefore`, `evalWhiteAfter`). UI, thanh đánh giá và biểu đồ chỉ dùng điểm góc nhìn Trắng.
- Mỗi thế cờ lấy tối đa 3 biến (MultiPV 3), mỗi biến gồm `score` (`cp` hoặc `mate`), `depth`, `pvUci` và `pvSan` (chuyển hợp lệ bằng chess.js, dừng an toàn nếu gặp nước không hợp lệ).
- Watchdog theo `movetimeMs + ENGINE_TIMEOUT_EXTRA_MS`; khi timeout hoặc hủy sẽ gửi `stop`, chờ ngắn rồi kill worker nếu cần và tự khởi động lại worker đó. Không dùng kết quả dở dang làm kết quả cuối.
- **Cache LRU** (`PositionCache`) khóa theo `engine name | author | nnue | threads | hash | wdl` + `FEN + depth + movetimeMs + multipv + skill`. Cache bị xóa khi khởi tạo lại engine, trả bản sao phòng thủ (clone) để client không thể sửa dữ liệu cache, và bị tắt cho nước đi chơi (`cache: false`) để trận đấu không bị lặp lại cùng một nước máy.
- Khi review, các thế cờ được phân tích theo lô tối đa 2 request song song (theo số worker), nhưng nước đi vẫn được phát và phân loại đúng thứ tự ván cờ. Thế cờ lặp lại (lặp thế, chuyển vị, bỏ qua đồng hồ) chỉ gửi Stockfish một lần. Lỗi/hủy sẽ hủy toàn bộ lô và không gửi summary giả.
- `movetime` chỉ là trần an toàn theo độ sâu (`12 → 1.1s`, `14 → 1.7s`, `16 → 2.8s`, `18 → 4.5s`); Stockfish dừng ngay khi đạt độ sâu yêu cầu.

### 2. Phân loại nước đi bằng WintrChess (`wintrchess/classify`)

Toàn bộ nhãn nước đi do **thuật toán WintrChess gốc** quyết định, không còn dùng bộ phân loại tự viết cũ. Phần tích hợp nằm ở `server/review/wintrchess.js`; file này chỉ chuyển đổi dữ liệu Stockfish/UCI (FEN, nước UCI, MultiPV, điểm White POV) sang `ClassifyOptions` của thư viện rồi ánh xạ tên nhãn sang nhãn tiếng Việt của ứng dụng, **không viết lại hay đơn giản hóa logic phân loại**.

- **Nguồn & phiên bản:** npm `wintrchess@1.2.12`, module `wintrchess/classify`, từ repository [WintrCat/wintrchess-lib](https://github.com/WintrCat/wintrchess-lib) (commit `6b434a463e94579b751127ef55e8d2831d511911`). Website [WintrCat/wintrchess](https://github.com/WintrCat/wintrchess) (commit `d145b20968955ca955cafe3fc3b51305f3bf41f9`) cũng được đọc để so sánh.
- **Vì sao chọn thư viện thay vì mã website:** website đang dùng thuật toán cũ hơn (GPL-3.0, chưa có nhãn `miss`, chưa có bộ kiểm thử classifier); thư viện mới hơn (AGPL-3.0-only) có đầy đủ `miss`, `critical` (Great), `okay` (Good), `theory` (Book), bộ kiểm thử mẫu và phần đánh giá quân bị treo/trao đổi dùng SEE + `chessops` có xét nước bị ghim, tia X, bắt lại quân, quân bị vây bắt và nước bắt "thuốc độc". Thư viện được tích hợp nguyên bản qua dependency npm.
- **Giấy phép:** `wintrchess` là AGPL-3.0-only nên dự án được phát hành theo `LICENSE` AGPL-3.0-only; mã nguồn tương ứng công khai tại https://github.com/minhmoi07/chess (liên kết ở chân trang). `chessops` là GPL-3.0-or-later, tương thích AGPLv3. Chi tiết ở `THIRD_PARTY_NOTICES.md`.
- **Chuẩn hóa dữ liệu:** điểm Stockfish (vốn theo bên đi) được đổi sang góc nhìn Trắng cho cả hai thế cờ trước/sau; PV UCI được dựng thành chuỗi `ContextualMove` của `chessops`; MultiPV giữ `index` 1-based và `depth`; mate score giữ nguyên dạng `mate`.
- **Hai điểm tương thích nhỏ ở lớp adapter:** (1) WintrChess website kiểm tra `forced` trên thế cờ **trước** nước đi, còn thư viện 1.2.12 kiểm tra sau nước đi, nên adapter dùng chính `hasLegalMoveCount()` của thư viện trên thế cờ trước và loại nhánh `forced` nội bộ; (2) chiếu hết và thế cờ hết nước đi (hòa) không có biến Stockfish kế tiếp nên adapter xử lý checkmate = `best`, hòa = evaluation 0 trước khi gọi `classify()`. Không có ngưỡng mới nào được thêm.
- **Ánh xạ nhãn:** `brilliant → brilliant`, `critical → great` (Tuyệt vời), `best → best`, `excellent → excellent`, `okay → good` (Tốt), `inaccuracy → inaccuracy`, `mistake → mistake`, `blunder → blunder`, `miss → miss`, `theory → book` (Lý thuyết), `forced → forced`. Nhãn `risky` có trong kiểu dữ liệu của thư viện nhưng hàm `classify()` hiện không bao giờ trả về; nếu tương lai có sẽ báo lỗi rõ thay vì tự gán nhãn giả.
- **Brilliant/Great/Book/Forced:** giữ nguyên toàn bộ quy tắc gốc của WintrChess (hy sinh quân, quân bị tấn công theo SEE có xét ghim/bắt lại/tia X, giá trị vật chất, quân bị vây bắt, không phải nước đưa quân vào an toàn, không phải nước đã thắng sẵn, xử lý chiếu hết/bắt buộc/khai cuộc). Không thêm ngưỡng riêng để ép giống Chess.com.
- **Nhãn `Tricky`:** không có trong WintrChess nên không được tạo ra; UI vẫn hiển thị 11 nhãn hiện có và không gán nhãn giả.

### 3. Công thức xác suất thắng, Expected Points & độ chính xác

- **Xác suất thắng** (mô hình logistic Lichess, `k = 0.00368208`, clamp centipawn ±1000):
  - `winPercent(cp) = 100 / (1 + exp(−0.00368208 × cp))` (trong khoảng 0–100).
  - Mate dương → 100; mate âm → 0; thiếu dữ liệu → 50.
  - `Expected Points = winPercent / 100` (0–1).
- **Độ chính xác từng nước** (0–100, làm tròn 1 chữ số):
  - Nước số 1 của Stockfish được chuẩn hóa về 100 (tránh nhiễu tìm kiếm giữa hai lần phân tích độc lập).
  - Nước khác: `clamp(103.1668100711649 × exp(−0.04354415386753951 × winDrop) − 3.166924740191411 + 1, 0, 100)`, trong đó `winDrop` là mức giảm xác suất thắng (thang 0–100) theo góc nhìn người đi.
  - Nước làm tăng xác suất thắng cũng được tính là 100.
- **Độ chính xác cả ván** (theo từng bên, làm tròn số nguyên):
  - Cửa sổ biến động có kích thước `clamp(floor(n/10), 2, 8)` trên chuỗi xác suất thắng của Trắng; mỗi cửa sổ có trọng số là độ lệch chuẩn được kẹp trong `[0.5, 12]`. Chuỗi cửa sổ được bổ sung các bản sao của cửa sổ đầu (tối đa `max(0, w − 2)` bản) trước khi trượt.
  - Mỗi bên có: trung bình có trọng số theo biến động (`weighted`) và trung bình điều hòa của độ chính xác từng nước (`harmonic`; đúng như Lichess, một nước 0% làm trung bình điều hòa bằng 0).
  - Độ chính xác ván = `(weighted + harmonic) / 2`. Cách này trừng phạt các nước rất tệ mạnh hơn trung bình cộng thường, và ổn định khi tính lại trên cùng dữ liệu.
  - Nếu thiếu evaluation của bất kỳ nước nào, độ chính xác trả về `null` thay vì bịa số.
- **Lưu ý trung thực**: các công thức trên lấy cảm hứng từ mô hình công khai của Lichess (đã nghiên cứu ý tưởng, không sao chép mã nguồn GPL/AGPL). Chúng **không phải** mô hình độc quyền của Chess.com và ứng dụng **không tuyên bố đạt độ chính xác hay nhãn giống hệt Chess.com**. Kết quả có thể khác biệt theo độ sâu, phần cứng, phiên bản Stockfish và ngưỡng phân loại.

### 4. Chẩn đoán ván hồi quy & so sánh thuật toán cũ

Ván hồi quy dùng trong bộ test tích hợp:

```
1. e4 e5 2. Nf3 Nc6 3. Bc4 Nh6 4. d3 Be7 5. Bxh6 gxh6 *
```

Kết quả chạy trên cùng dữ liệu Stockfish 19 (độ sâu 12–14, test `tests/engine.test.js`):

| Nước | Thuật toán cũ (đã xóa) | WintrChess 1.2.12 | Ghi chú |
| --- | --- | --- | --- |
| `1.e4` … `3.Bc4` | `book` | `theory` → **Book** | Cùng khái niệm, đổi tên nhãn |
| `3...Nh6` | `inaccuracy` | `inaccuracy` / tốt hơn tùy độ sâu | Ngoài sách khai cuộc, là nước yếu nhất của Đen |
| `4.d3` | `good` | `excellent` | Ngưỡng Win% của WintrChess khác bản cũ |
| `4...Be7` | `excellent` | `best` hoặc `excellent` | Stockfish 19 vẫn chọn `4...d6`; `Be7` mất ~0.6–1.8% Win% nên nằm sát ngưỡng Best `< 1%` của WintrChess; không hardcode `Be7` thành Best |
| `5.Bxh6` | `best` (không Brilliant) | `best` (không Brilliant) | Đổi tượng lấy mã ngang giá, không phải hy sinh |

- Điểm trước/sau `4...Be7` vẫn được kiểm tra hai chiều: âm theo góc nhìn Đen (bên đi), dương theo góc nhìn Trắng; không đảo dấu.
- Ván hồi quy không có Brilliant giả và không có Blunder.
- **Khác biệt đáng chú ý với ván Opera:** nước `16.Qb8+` (hy sinh Hậu buộc chiếu hết) được thuật toán cũ và website WintrChess xếp `brilliant`, nhưng thư viện `wintrchess@1.2.12` xếp `best` vì `isMoveImportant()` từ chối mọi nước mà thế cờ **sau khi đi** đã thắng ≥ 93% (bao gồm mate score). Đây là quy tắc gốc của phiên bản thư viện đang dùng, không bị sửa để giống Chess.com; test `tests/engine.test.js` ghi nhận rõ hiện tượng này. Ngược lại, ván Legall `5.Nxe5` (hy sinh Hậu thực sự) được WintrChess nhận đúng là `brilliant`, trong khi thuật toán cũ chỉ cho `great`.

## Kiểm thử

```bash
npm test
```

Bộ test Vitest gồm 8 tệp:

- `tests/classify.test.js`: công thức win%, WDL, Expected Points, độ chính xác từng nước và cả ván (Lichess), kiểm tra cấu hình accuracy-only.
- `tests/review.test.js`: đọc PGN (chiếu hết, hòa, `SetUp`/`FEN`, lỗi tiếng Việt), chuyển UCI→SAN (nhập thành, bắt tốt qua đường, phong cấp), ghép điểm trước/sau, đảo góc nhìn Đen, terminal, tóm tắt 11 nhãn và accuracy, `reviewGame` với pool giả, hủy giữa chừng.
- `tests/engine.test.js` (tích hợp Stockfish 19 thật, tự bỏ qua nếu chưa có `engine/stockfish`): metadata UCI/NNUE/WDL, MultiPV, tính hợp lệ của PV, không đảo dấu điểm, cache & clone phòng thủ, abort/timeout & phục hồi, ván hồi quy `Be7`, ghi nhận khác biệt Opera `16.Qb8+`, Brilliant thật Legall `5.Nxe5`, ván chiếu hết thường không sinh Brilliant giả, sai lầm để mất Hậu là Blunder thật.
- `tests/tactics.test.js`: ước lượng thiệt hại quân (chỉ hiển thị trên thẻ huấn luyện viên, không dùng để phân loại), mất quân theo biến, bắt lại trượt, đầu vào lỗi.
- `tests/wintrchess.test.js`: adapter WintrChess — phiên bản, ánh xạ nhãn, đổi điểm White POV cho hai bên, chuyển PV UCI nhập thành thành ContextualMove, Forced trước nước đi, chiếu hết, khai cuộc, Miss/Mistake và hòa terminal.
- `tests/book-cache.test.js`: sách khai cuộc CC0 và cache LRU của engine (không còn dùng để gán nhãn Book; Book do WintrChess quyết định).
- `tests/uci.test.js`: parser UCI (`info`, `score cp/mate`, `pv`, `multipv`, `bestmove`, option, timeout).
- `tests/coach.test.js`: prompt AI chỉ diễn giải dữ liệu Stockfish, không đổi nhãn; định dạng điểm/độ chính xác; endpoint/model.

Trong quá trình phát triển đã kiểm thử trình duyệt thật bằng Chromium headless qua Chrome DevTools Protocol (không kèm dependency Playwright trong repo): nhập PGN và phân tích end-to-end với Stockfish 19, đồng bộ bàn cờ–danh sách nước–biểu đồ, chụp ảnh giao diện desktop, kiểm tra mũi tên và badge phân loại. Logic nhập thành/ăn quân/bắt tốt qua đường/phong cấp được kiểm thử bằng unit test và mô phỏng diff bàn cờ.

Giới hạn đã biết:

- Phân tích trên server dùng độ sâu 12–18 (tùy chọn), nhẹ hơn nhiều so với phân tích đám mây của các nền tảng thương mại; một số nước rất sát nhau có thể đổi nhãn khi tăng độ sâu hoặc đổi phiên bản Stockfish.
- Phân loại là mô hình heuristic dựa trên Stockfish + luật tĩnh + sách khai cuộc CC0, không dùng tablebase cho tàn cuộc và không có sách khai cuộc sau 20 nước rưỡi.
- Chất lượng lời giải thích AI phụ thuộc hoàn toàn vào endpoint/model bạn tự cấu hình; ứng dụng không bán hoặc cung cấp sẵn model.
- Quick Tunnel đổi URL sau mỗi lần mở lại tunnel/VPS.
- Ứng dụng không liên kết với Chess.com và không sử dụng tài nguyên độc quyền của Chess.com.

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
  engine/pool.js        pool Stockfish, hàng đợi ưu tiên, cache, hủy/timeout, tự hồi sinh
  engine/uci.js         đọc/ghi giao thức UCI, option & NNUE metadata
  review/wintrchess.js   adapter gọi trực tiếp wintrchess/classify (AGPL-3.0-only)
  review/classify.js     công thức win%/EP/Accuracy Lichess (không phân loại nước đi)
  review/tactics.js      ước lượng thiệt hại quân cho thẻ huấn luyện viên
  review/review.js      đọc PGN, phân tích theo lô, ghép điểm trước/sau, tổng kết
  review/book.js        tra cứu sách khai cuộc
  review/openings.json  dữ liệu khai cuộc CC0 (Lichess chess-openings)
  review/cache.js       cache LRU kết quả phân tích
src/
  App.tsx               điều phối Chơi / Phân tích / Cài đặt, tùy chọn bàn cờ
  components/           ChessBoard, EvalChart, MoveList, CoachCard, ReviewView, SettingsModal…
  hooks/                kết nối engine, health, phiên phân tích
  lib/                  kiểu dữ liệu, WebSocket client, prompt & client LLM, định dạng
scripts/
  install-stockfish.sh  tải Stockfish chính thức
  setup.sh              cài một lệnh
  build-openings.mjs    dựng lại openings.json từ dữ liệu CC0
  start-online.sh       giám sát server + Cloudflare Quick Tunnel
  quick-tunnel.sh       tải cloudflared (nếu cần), mở Quick Tunnel, ghi URL, báo Telegram
  show-url.sh           in URL hiện tại
deploy/                 unit systemd mẫu
tests/                  kiểm thử Vitest (đơn vị + tích hợp Stockfish)
bin/, run/              cloudflared tự tải, log & tunnel-url.txt (không commit)
```

### Giao thức ngắn gọn

- REST: chỉ có `GET /api/health` (trả metadata engine, NNUE, hàng đợi, cache, giới hạn). Không có endpoint nào chuyển tiếp yêu cầu tới LLM.
- WebSocket `/ws` (JSON):
  - Client → server: `play {id, fen, level}`, `analyze {id, fen, depth, multipv, movetimeMs}`, `review {id, pgn, depth}`, `cancel {id}`, `ping`.
  - Server → client: `ready`, `bestmove`, `analysis`, `analysisDone`, `reviewStart`, `reviewMove`, `reviewSummary`, `reviewDone`, `error`, `pong`.
- Cấp độ chơi do server quy định cố định; client chỉ gửi số cấp 1–6.

## Xử lý sự cố

- **“Stockfish chưa sẵn sàng trên máy chủ”**: chạy `npm run install:engine` rồi khởi động lại server. Kiểm tra `engine/stockfish` tồn tại và chạy được (`engine/stockfish` rồi gõ `uci`).
- **Cổng 3000 đang được dùng**: đặt `PORT=3001` khi chạy, và mở tunnel tới cổng tương ứng.
- **AI báo “Không gọi được endpoint từ trình duyệt”**: kiểm tra URL đầy đủ, kết nối mạng, CORS của nhà cung cấp, và với trang HTTPS thì endpoint cũng phải là HTTPS.
- **AI báo 401/403**: API key sai hoặc thiếu quyền. **404**: sai endpoint hoặc Model ID.
- **PGN quá dài / quá nhiều nước**: giới hạn mặc định 200 nước rưỡi mỗi ván; có thể tăng `MAX_REVIEW_PLIES` (tối đa 400).
- **Phân tích chậm hoặc engine bận**: giảm số kết nối đồng thời, tăng `ENGINE_WORKERS` nếu VPS nhiều CPU, hoặc tăng `ENGINE_CACHE_ENTRIES` để tái sử dụng kết quả. Cache được khóa theo FEN + cấu hình + engine nên đổi độ sâu hoặc phiên bản sẽ tính lại.
- **Tải model thất bại**: một số nhà cung cấp không hỗ trợ `GET /models`; hãy tự nhập Model ID.
- **Chưa có URL Quick Tunnel / `npm run url` báo chưa có**: xem log `journalctl -u co-vua-hoc -f` (hoặc `run/tunnel.log`). Lần đầu cần mạng để tải `cloudflared` (~40 MB) vào `bin/cloudflared`; nếu tải thất bại, kiểm tra mạng rồi chạy lại hoặc cài `cloudflared` thủ công và đặt `CLOUDFLARED_BIN`.
- **Tunnel mở nhưng không vào được**: thử `TUNNEL_PROTOCOL=quic` trong `.env` (hoặc ngược lại về `http2` nếu đang để `quic`); kiểm tra `curl -I https://<url>` và log cloudflared.
- **URL thay đổi sau khi VPS khởi động lại**: đúng với Quick Tunnel (tên miền ngẫu nhiên). Cấu hình Telegram trong `.env` để nhận URL mới, hoặc dùng Named Tunnel nếu cần tên miền cố định.
- **VPS tự tắt / khởi động lại liên tục**: bật service `sudo systemctl enable co-vua-hoc` (service đã có `Restart=always` và `StartLimitIntervalSec=0`); kiểm tra `systemctl is-enabled co-vua-hoc`, `systemctl is-active co-vua-hoc`.

## Giấy phép & ghi công

Dự án phát hành theo **AGPL-3.0-only** (`LICENSE`) do tích hợp trực tiếp thư viện `wintrchess@1.2.12` (AGPL-3.0-only). Mã nguồn tương ứng: https://github.com/minhmoi07/chess. Repository website WintrChess (GPL-3.0), chess.com.puter và Open Game Review chỉ được đọc để so sánh; không sao chép mã nguồn của chúng. Xem chi tiết trong `THIRD_PARTY_NOTICES.md`. Tóm tắt: Stockfish (GPL-3.0-or-later, tải riêng khi cài đặt), bộ quân Staunty của sadsnake1 (CC BY-NC-SA 4.0, không dùng cho mục đích thương mại), phông Nunito (SIL OFL 1.1), Lucide Icons (ISC), chess.js (BSD-2-Clause), dữ liệu khai cuộc Lichess `chess-openings` (CC0-1.0), React / Express / ws / Vite (MIT).
