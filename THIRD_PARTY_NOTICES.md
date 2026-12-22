# Thành phần bên thứ ba

Dự án dùng các thành phần mã nguồn mở sau:

| Thành phần | Giấy phép | Nguồn |
| --- | --- | --- |
| WintrChess (`wintrchess@1.2.12`) | AGPL-3.0-only | https://github.com/WintrCat/wintrchess-lib |
| chessops | GPL-3.0-or-later | https://github.com/niklasf/chessops |
| Stockfish | GPL-3.0-or-later | https://github.com/official-stockfish/Stockfish |
| Cloudflare cloudflared | Apache-2.0 | https://github.com/cloudflare/cloudflared |
| Bộ quân cờ Staunty (tác giả sadsnake1) | CC BY-NC-SA 4.0 | https://github.com/lichess-org/lila/tree/master/public/piece/staunty |
| Phông chữ Nunito | SIL Open Font License 1.1 | https://github.com/googlefonts/nunito (văn bản giấy phép: `public/fonts/OFL.txt`) |
| Lucide Icons (`lucide-react`) | ISC | https://lucide.dev |
| Dữ liệu khai cuộc Lichess `chess-openings` (đóng gói trong `server/review/openings.json`) | CC0-1.0 | https://github.com/lichess-org/chess-openings |
| chess.js | BSD-2-Clause | https://github.com/jhlywa/chess.js |
| React, React DOM | MIT | https://react.dev |
| Express | MIT | https://expressjs.com |
| ws | MIT | https://github.com/websockets/ws |
| Vite, Vitest, TypeScript, concurrently (chỉ dùng khi phát triển) | MIT / Apache-2.0 | https://vite.dev, https://vitest.dev, https://www.typescriptlang.org |

## Lưu ý

- **Stockfish** không được đưa vào kho mã nguồn. Script `scripts/install-stockfish.sh` tải bản phát hành chính thức từ GitHub về `engine/stockfish` trên máy chủ. Stockfish là phần mềm tự do theo GPL-3.0-or-later; nếu bạn phân phối lại bản đã chỉnh sửa hoặc binary kèm sản phẩm, hãy tuân thủ GPL.
- **Bộ quân cờ Staunty** theo giấy phép CC BY-NC-SA 4.0 (ghi công tác giả, không dùng cho mục đích thương mại, chia sẻ tương tự). Nếu triển khai cho mục đích thương mại, hãy thay bằng bộ quân cờ khác có giấy phép phù hợp trong `public/pieces/staunty/`.
- **Cloudflare cloudflared** không được đưa vào kho mã nguồn. Script `scripts/quick-tunnel.sh` tải binary chính thức về `bin/cloudflared` khi chạy Cloudflare Quick Tunnel (hoặc dùng bản đã cài trong `PATH`). Việc dùng Quick Tunnel còn tuân theo điều khoản dịch vụ của Cloudflare.
- **Dữ liệu khai cuộc Lichess `chess-openings`** được phát hành theo CC0-1.0 (phạm vi công cộng). Tệp `server/review/openings.json` được tạo bởi `scripts/build-openings.mjs` từ bộ dữ liệu này (7.717 thế cờ, tối đa 20 nước rưỡi); không cần ghi công theo giấy phép nhưng dự án vẫn ghi rõ nguồn.
- **AI huấn luyện viên** chỉ là lời giải thích dựa trên dữ liệu Stockfish do người dùng tự cấu hình endpoint và model. Ứng dụng không đi kèm API key hay model AI nào.
- Dự án không liên kết với Chess.com và không sử dụng hình ảnh, biểu tượng hay tài nguyên độc quyền của Chess.com. Bộ biểu tượng dùng Lucide (ISC) và hệ màu tự thiết kế; phương pháp phân loại/độ chính xác được ghi rõ trong `README.MD`, không tuyên bố trùng khớp với sản phẩm thương mại nào.
- **WintrChess (`wintrchess@1.2.12`, module `wintrchess/classify`)** được tích hợp trực tiếp làm dependency để phân loại nước đi. Thư viện phát hành theo **AGPL-3.0-only** (https://github.com/WintrCat/wintrchess-lib, commit `6b434a463e94579b751127ef55e8d2831d511911`). Vì vậy mã nguồn dự án này được phát hành theo AGPL-3.0-only (xem `LICENSE`); người dùng tương tác qua mạng có thể tải mã nguồn tương ứng tại https://github.com/minhmoi07/chess. `chessops` (GPL-3.0-or-later) là dependency của WintrChess và tương thích với AGPLv3. Phần adapters `server/review/wintrchess.js` chỉ chuyển đổi dữ liệu Stockfish/UCI sang định dạng của thư viện, không viết lại thuật toán phân loại.
- **Repository website WintrChess** (https://github.com/WintrCat/wintrchess, GPL-3.0, commit `d145b20968955ca955cafe3fc3b51305f3bf41f9`) và các dự án tham khảo [reynoldsnlp/chess.com.puter](https://github.com/reynoldsnlp/chess.com.puter), [rajmaurya0904/open-game-review](https://github.com/rajmaurya0904/open-game-review) chỉ được đọc để so sánh thuật toán/giấy phép; không sao chép mã nguồn của chúng. Công thức xác suất thắng và Accuracy tham khảo mô tả công khai của Lichess (`lichess.org/page/accuracy`, `lila`).
