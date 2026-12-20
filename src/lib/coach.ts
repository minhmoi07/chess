import { CLASSIFICATION_LABELS, formatEval, formatResultLabel } from './format';
import type { EngineLine, EngineScore, ReviewGame, ReviewedMove } from './types';

export const COACH_SYSTEM_PROMPT = `Bạn là huấn luyện viên cờ vua, chỉ diễn giải kết quả Stockfish cho người học.

QUY TẮC BẮT BUỘC:
1. Chỉ dùng dữ liệu Stockfish được cung cấp. Không tự đánh giá nước đi, không đổi nhãn phân loại, không bịa nước đi hay biến không có trong dữ liệu.
2. Nhãn phân loại và điểm số đã do Stockfish quyết định. Bạn chỉ giải thích lý do theo dữ liệu đó. Nếu dữ liệu không đủ để giải thích một ý, hãy nói: "Không đủ dữ liệu Stockfish để kết luận."
3. Trả lời bằng tiếng Việt, giọng huấn luyện viên, ngắn gọn 2-4 câu (tối đa 90 từ). Không chào hỏi, không tiêu đề, không dùng markdown, không nhắc lại nguyên văn các con số một cách máy móc.
4. Khi nước đã đi TRÙNG nước tốt nhất của Stockfish: giải thích vì sao nước đó mạnh, dựa trên biến chính và điểm số.
5. Khi nước đã đi KHÁC nước tốt nhất:
   - Nếu nhãn là "Tốt" hoặc "Xuất sắc": nói rõ đây không phải lỗi, giải thích ý tưởng của nước tốt nhất mà Stockfish ưu tiên hơn và vì sao nước đã đi vẫn ổn theo điểm số.
   - Nếu nhãn là "Không chính xác", "Sai lầm" hoặc "Sai nghiêm trọng": nêu nước tốt nhất cùng ý tưởng chính, rồi chỉ ra nước đã đi làm mất điều gì theo biến Stockfish (quân, ô kiểm soát, cấu trúc, thế công, hoặc để đối phương có nước phản đòn cụ thể).
6. Dùng ký hiệu SAN (ví dụ Nf3, exd5, O-O) khi nhắc nước đi. Không mở đầu bằng "Nước này tốt/sai"; đi thẳng vào lý do.`;

export interface CoachInput {
  move: ReviewedMove;
  game: ReviewGame;
  engineName: string;
}

function sanitizeHeader(value: string | undefined, fallback: string): string {
  if (!value || value.trim() === '' || value.trim() === '?') return fallback;
  return value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/["`]/g, "'")
    .slice(0, 60)
    .trim();
}

function flipScore(score: EngineScore): EngineScore {
  return { type: score.type, value: -score.value };
}

function formatLine(line: EngineLine, index: number, negate: boolean): string {
  const score = negate ? flipScore(line.score) : line.score;
  const first = line.pvSan[0] || line.pvUci[0] || '?';
  const variation = line.pvSan.slice(0, 8).join(' ') || '(không có biến)';
  return `  ${index}. ${first} — điểm ${formatEval(score)} — biến: ${variation} (độ sâu ${line.depth})`;
}

/**
 * Build the two messages sent directly from the browser to the user's
 * OpenAI-compatible endpoint. Stockfish has already decided the verdict; the
 * model only receives those facts and is told not to overrule them.
 */
export function buildCoachMessages({
  move,
  game,
  engineName,
}: CoachInput): { system: string; user: string } {
  const mover = move.color === 'w' ? 'Trắng' : 'Đen';
  const opponent = move.color === 'w' ? 'Đen' : 'Trắng';
  const whiteName = sanitizeHeader(game.headers.White, 'Trắng');
  const blackName = sanitizeHeader(game.headers.Black, 'Đen');
  const label = CLASSIFICATION_LABELS[move.classification];
  const bestSan = move.bestSan || move.bestUci || 'không rõ';

  const beforeLines =
    move.topLinesBefore.length > 0
      ? move.topLinesBefore.map((line, index) => formatLine(line, index + 1, false)).join('\n')
      : '  (không có dữ liệu)';

  const afterLines =
    move.topLinesAfter.length > 0
      ? move.topLinesAfter.map((line, index) => formatLine(line, index + 1, true)).join('\n')
      : '  (không có dữ liệu)';

  let afterStatus: string;
  if (move.terminalAfter === 'checkmate') {
    afterStatus = `thế cờ kết thúc bằng chiếu hết, ${mover} thắng`;
  } else if (move.terminalAfter === 'draw') {
    afterStatus = 'thế cờ kết thúc với kết quả hòa';
  } else {
    afterStatus = 'thế cờ tiếp tục';
  }

  let bestReplyText = '- Không có phản đòn nào: thế cờ đã kết thúc.';
  if (move.bestReply && move.terminalAfter === null) {
    const reply = move.bestReply;
    const replySan = reply.san || reply.uci || '?';
    const variation = reply.pvSan.slice(0, 8).join(' ') || '(không có biến)';
    bestReplyText = `- Phản đòn tốt nhất của ${opponent}: ${replySan} — điểm ${formatEval(
      reply.evalForMover,
    )} (góc nhìn ${mover}) — biến: ${variation}`;
  }

  const user = `DỮ LIỆU STOCKFISH (nguồn duy nhất được phép dùng):
- Ván: Trắng "${whiteName}" gặp Đen "${blackName}"; kết quả: ${formatResultLabel(
    game.result,
  )} (${game.result}); động cơ: ${engineName}.
- Nước đang xét: nước thứ ${move.moveNumber}, ${mover} đi ${move.san} (nước rưỡi thứ ${
    move.ply
  } của ván).
- Nhãn phân loại do Stockfish quyết định: "${label}" (mã: ${move.classification}).
- Độ giảm lợi thế theo Stockfish: ${move.winDrop.toFixed(
    1,
  )}% điểm kỳ vọng; độ chính xác ước tính của nước này: ${move.accuracy.toFixed(1)}%.
- Nước tốt nhất của Stockfish: ${bestSan} (${
    move.isBest ? 'TRÙNG nước đã đi' : 'KHÁC nước đã đi'
  }).

THẾ CỜ TRƯỚC KHI ĐI — FEN: ${move.beforeFen}
- Lượt: ${mover}. Mọi điểm dưới đây theo góc nhìn ${mover} (số dương = ${mover} tốt hơn).
- Điểm Stockfish: ${formatEval(move.evalBefore)}.
- Các phương án hàng đầu của Stockfish:
${beforeLines}

THẾ CỜ SAU KHI ĐI ${move.san} — FEN: ${move.afterFen}
- Lượt: ${opponent}. Mọi điểm dưới đây đã quy đổi theo góc nhìn ${mover} (số dương = ${mover} tốt hơn).
- Điểm Stockfish: ${formatEval(move.evalAfter)} (${afterStatus}).
${bestReplyText}
- Các phương án hàng đầu của ${opponent} (điểm đã quy đổi theo góc nhìn ${mover}):
${afterLines}

YÊU CẦU: Giải thích nước thứ ${move.moveNumber} (${move.san}) theo đúng quy tắc, chỉ dựa trên dữ liệu trên.`;

  return { system: COACH_SYSTEM_PROMPT, user };
}

/**
 * Normalize an endpoint into an OpenAI-compatible /chat/completions URL.
 * A full endpoint is kept as-is; a base URL gets /chat/completions appended.
 */
export function resolveChatEndpoint(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return trimmed;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return trimmed;
  url.hash = '';
  const path = url.pathname.replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(path)) {
    url.pathname = path;
  } else {
    url.pathname = `${path}/chat/completions`.replace(/\/{2,}/g, '/');
  }
  return url.toString();
}

export function modelsEndpoint(input: string): string {
  const resolved = resolveChatEndpoint(input);
  if (!resolved) return '';
  try {
    const url = new URL(resolved);
    if (!/\/chat\/completions$/i.test(url.pathname)) return '';
    url.pathname = url.pathname.replace(/\/chat\/completions$/i, '/models');
    return url.toString();
  } catch {
    return '';
  }
}

export function validateEndpointInput(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return 'Hãy nhập endpoint API.';
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return 'Endpoint không hợp lệ. Ví dụ: https://api.openai.com/v1/chat/completions';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return 'Endpoint phải bắt đầu bằng http:// hoặc https://.';
  }
  return null;
}

export interface OpenAiLikeResponse {
  choices?: Array<{
    message?: { content?: unknown };
    text?: unknown;
  }>;
}

function contentToText(content: unknown): string {
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          const record = part as { text?: unknown; content?: unknown };
          if (typeof record.text === 'string') return record.text;
          if (typeof record.content === 'string') return record.content;
        }
        return '';
      })
      .join('')
      .trim();
  }
  return '';
}

/** Extract assistant text from common OpenAI-compatible response shapes. */
export function extractLlmContent(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const response = payload as OpenAiLikeResponse;
  const choice = response.choices?.[0];
  if (!choice) return '';
  const fromMessage = contentToText(choice.message?.content);
  if (fromMessage) return fromMessage;
  return contentToText(choice.text);
}

/** Remove lightweight markdown so the explanation renders cleanly as plain text. */
export function cleanAiText(text: string): string {
  return text
    .replace(/```[a-zA-Z]*\n?/g, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*[-*][ \t]+/gm, '• ')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Pull a readable message out of an error response body. */
export function extractLlmErrorMessage(body: string, status: number): string {
  let detail = '';
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === 'object') {
      const record = parsed as Record<string, unknown>;
      const error = record.error;
      if (typeof error === 'string') {
        detail = error;
      } else if (error && typeof error === 'object') {
        const message = (error as Record<string, unknown>).message;
        if (typeof message === 'string') detail = message;
      }
      if (!detail && typeof record.message === 'string') detail = record.message;
      if (!detail && typeof record.detail === 'string') detail = record.detail;
    }
  } catch {
    detail = body.trim();
  }

  detail = detail.replace(/\s+/g, ' ').slice(0, 240);

  if (status === 401 || status === 403) {
    return `API key không hợp lệ hoặc không đủ quyền (HTTP ${status}).`;
  }
  if (status === 404) {
    return detail
      ? `Không tìm thấy endpoint hoặc model (HTTP 404): ${detail}`
      : 'Không tìm thấy endpoint hoặc model (HTTP 404). Kiểm tra lại Endpoint và Model ID.';
  }
  if (status === 429) {
    return 'Nhà cung cấp AI đang giới hạn tốc độ (HTTP 429). Thử lại sau ít phút.';
  }
  return detail ? `AI trả về lỗi (HTTP ${status}): ${detail}` : `AI trả về lỗi HTTP ${status}.`;
}
