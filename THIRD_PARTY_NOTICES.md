# Thành phần bên thứ ba

Dự án dùng các thành phần mã nguồn mở sau:

| Thành phần | Giấy phép | Nguồn |
| --- | --- | --- |
| Stockfish | GPL-3.0-or-later | https://github.com/official-stockfish/Stockfish |
| Cloudflare cloudflared | Apache-2.0 | https://github.com/cloudflare/cloudflared |
| Bộ quân cờ Staunty (tác giả sadsnake1) | CC BY-NC-SA 4.0 | https://github.com/lichess-org/lila/tree/master/public/piece/staunty |
| Phông chữ Nunito | SIL Open Font License 1.1 | https://github.com/googlefonts/nunito (văn bản giấy phép: `public/fonts/OFL.txt`) |
| Lucide Icons (`lucide-react`) | ISC | https://lucide.dev |
| chess.js | BSD-2-Clause | https://github.com/jhlywa/chess.js |
| React, React DOM | MIT | https://react.dev |
| Express | MIT | https://expressjs.com |
| ws | MIT | https://github.com/websockets/ws |
| Vite, Vitest, TypeScript, concurrently (chỉ dùng khi phát triển) | MIT / Apache-2.0 | https://vite.dev, https://vitest.dev, https://www.typescriptlang.org |

## Lưu ý

- **Stockfish** không được đưa vào kho mã nguồn. Script `scripts/install-stockfish.sh` tải bản phát hành chính thức từ GitHub về `engine/stockfish` trên máy chủ. Stockfish là phần mềm tự do theo GPL-3.0-or-later; nếu bạn phân phối lại bản đã chỉnh sửa hoặc binary kèm sản phẩm, hãy tuân thủ GPL.
- **Bộ quân cờ Staunty** theo giấy phép CC BY-NC-SA 4.0 (ghi công tác giả, không dùng cho mục đích thương mại, chia sẻ tương tự). Nếu triển khai cho mục đích thương mại, hãy thay bằng bộ quân cờ khác có giấy phép phù hợp trong `public/pieces/staunty/`.
- **Cloudflare cloudflared** không được đưa vào kho mã nguồn. Script `scripts/quick-tunnel.sh` tải binary chính thức về `bin/cloudflared` khi chạy Cloudflare Quick Tunnel (hoặc dùng bản đã cài trong `PATH`). Việc dùng Quick Tunnel còn tuân theo điều khoản dịch vụ của Cloudflare.
- **AI huấn luyện viên** chỉ là lời giải thích dựa trên dữ liệu Stockfish do người dùng tự cấu hình endpoint và model. Ứng dụng không đi kèm API key hay model AI nào.
