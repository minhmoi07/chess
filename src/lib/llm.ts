import {
  cleanAiText,
  extractLlmContent,
  extractLlmErrorMessage,
  modelsEndpoint,
  resolveChatEndpoint,
  validateEndpointInput,
} from './coach';
import type { LlmSettings } from './types';

export const LLM_STORAGE_KEY = 'co-vua.llm.v1';
export const EMPTY_LLM_SETTINGS: LlmSettings = { endpoint: '', model: '', apiKey: '' };

export type LlmErrorCode =
  | 'CONFIG'
  | 'INVALID_ENDPOINT'
  | 'NETWORK'
  | 'TIMEOUT'
  | 'HTTP'
  | 'EMPTY'
  | 'ABORTED';

export class LlmRequestError extends Error {
  code: LlmErrorCode;
  status?: number;

  constructor(message: string, code: LlmErrorCode, status?: number) {
    super(message);
    this.name = 'LlmRequestError';
    this.code = code;
    this.status = status;
  }
}

function createAbortError(): Error {
  const error = new Error('Đã hủy yêu cầu.');
  error.name = 'AbortError';
  return error;
}

export function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { name?: string }).name === 'AbortError');
}

export function loadLlmSettings(): LlmSettings {
  if (typeof window === 'undefined') return { ...EMPTY_LLM_SETTINGS };
  try {
    const raw = window.localStorage.getItem(LLM_STORAGE_KEY);
    if (!raw) return { ...EMPTY_LLM_SETTINGS };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...EMPTY_LLM_SETTINGS };
    const record = parsed as Record<string, unknown>;
    return {
      endpoint: typeof record.endpoint === 'string' ? record.endpoint : '',
      model: typeof record.model === 'string' ? record.model : '',
      apiKey: typeof record.apiKey === 'string' ? record.apiKey : '',
    };
  } catch {
    return { ...EMPTY_LLM_SETTINGS };
  }
}

export function saveLlmSettings(settings: LlmSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LLM_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private mode or storage full: settings still work for this tab.
  }
}

export function clearLlmSettings(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LLM_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function isLlmConfigured(settings: LlmSettings): boolean {
  return settings.endpoint.trim().length > 0 && settings.model.trim().length > 0;
}

function authHeaders(settings: LlmSettings): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const apiKey = settings.apiKey.trim();
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  return headers;
}

async function fetchFromBrowser(
  url: string,
  init: RequestInit,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<Response> {
  if (signal?.aborted) throw createAbortError();
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = () => controller.abort();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (timedOut) {
      throw new LlmRequestError('AI phản hồi quá lâu. Hãy thử lại.', 'TIMEOUT');
    }
    if (signal?.aborted) throw createAbortError();
    throw new LlmRequestError(
      'Không gọi được endpoint từ trình duyệt. Kiểm tra URL, kết nối mạng hoặc CORS của nhà cung cấp AI.',
      'NETWORK',
    );
  } finally {
    window.clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * Calls the user's OpenAI-compatible chat endpoint DIRECTLY from the browser.
 * The endpoint and API key never pass through this app's server.
 */
export async function callCoachLlm(
  settings: LlmSettings,
  messages: ChatMessage[],
  signal?: AbortSignal,
): Promise<string> {
  const endpointError = validateEndpointInput(settings.endpoint);
  if (endpointError) throw new LlmRequestError(endpointError, 'CONFIG');
  if (!settings.model.trim()) throw new LlmRequestError('Hãy nhập Model ID trong cài đặt AI.', 'CONFIG');

  const endpoint = resolveChatEndpoint(settings.endpoint);
  let response: Response;
  try {
    response = await fetchFromBrowser(
      endpoint,
      {
        method: 'POST',
        headers: authHeaders(settings),
        body: JSON.stringify({
          model: settings.model.trim(),
          messages,
          stream: false,
        }),
      },
      signal,
      90_000,
    );
  } catch (error) {
    if (error instanceof LlmRequestError && error.code === 'NETWORK') {
      throw new LlmRequestError(
        'Không gọi được endpoint từ trình duyệt. Kiểm tra URL, API key, kết nối mạng hoặc CORS của nhà cung cấp AI.',
        'NETWORK',
      );
    }
    throw error;
  }

  if (!response.ok) {
    let body = '';
    try {
      body = await response.text();
    } catch {
      // ignore unreadable error body
    }
    throw new LlmRequestError(extractLlmErrorMessage(body, response.status), 'HTTP', response.status);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new LlmRequestError('AI trả về dữ liệu không đọc được.', 'EMPTY');
  }

  const text = cleanAiText(extractLlmContent(payload));
  if (!text) {
    throw new LlmRequestError('AI không trả lời nội dung nào. Hãy thử lại hoặc đổi Model ID.', 'EMPTY');
  }
  return text;
}

/** Optional convenience: list model IDs straight from the provider. */
export async function fetchAvailableModels(
  settings: LlmSettings,
  signal?: AbortSignal,
): Promise<string[]> {
  const endpointError = validateEndpointInput(settings.endpoint);
  if (endpointError) throw new LlmRequestError(endpointError, 'INVALID_ENDPOINT');
  const endpoint = modelsEndpoint(settings.endpoint);
  if (!endpoint) throw new LlmRequestError('Endpoint không hợp lệ.', 'INVALID_ENDPOINT');

  const response = await fetchFromBrowser(
    endpoint,
    { method: 'GET', headers: authHeaders(settings) },
    signal,
    20_000,
  );

  if (!response.ok) {
    let body = '';
    try {
      body = await response.text();
    } catch {
      // ignore
    }
    const message = extractLlmErrorMessage(body, response.status);
    if (response.status === 404) {
      throw new LlmRequestError(
        'Endpoint này không hỗ trợ lấy danh sách model. Hãy tự nhập Model ID.',
        'HTTP',
        404,
      );
    }
    throw new LlmRequestError(message, 'HTTP', response.status);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new LlmRequestError('Không đọc được danh sách model.', 'EMPTY');
  }

  const data =
    payload && typeof payload === 'object' ? (payload as { data?: unknown }).data : undefined;
  if (!Array.isArray(data)) {
    throw new LlmRequestError('Không tìm thấy model nào từ endpoint này.', 'EMPTY');
  }
  const ids = data
    .map((item) => {
      if (!item || typeof item !== 'object') return '';
      const id = (item as { id?: unknown }).id;
      return typeof id === 'string' ? id.trim() : '';
    })
    .filter(Boolean);
  const unique = [...new Set(ids)].sort((a, b) => a.localeCompare(b));
  if (unique.length === 0) {
    throw new LlmRequestError('Không tìm thấy model nào từ endpoint này.', 'EMPTY');
  }
  return unique;
}
