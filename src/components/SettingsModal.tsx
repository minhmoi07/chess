import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Link as LinkIcon,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Modal } from './Modal';
import { resolveChatEndpoint, validateEndpointInput } from '../lib/coach';
import { fetchAvailableModels } from '../lib/llm';
import type { LlmSettings } from '../lib/types';

interface SettingsModalProps {
  settings: LlmSettings;
  engineName?: string;
  onSave: (settings: LlmSettings) => void;
  onClear: () => void;
  onClose: () => void;
}

export function SettingsModal({ settings, engineName, onSave, onClear, onClose }: SettingsModalProps) {
  const [endpoint, setEndpoint] = useState(settings.endpoint);
  const [model, setModel] = useState(settings.model);
  const [apiKey, setApiKey] = useState(settings.apiKey);
  const [showKey, setShowKey] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsMessage, setModelsMessage] = useState<string | null>(null);

  const hasSavedSettings = Boolean(settings.endpoint || settings.model || settings.apiKey);
  const resolvedPreview = endpoint.trim() ? resolveChatEndpoint(endpoint) : '';
  const showPreview =
    Boolean(resolvedPreview) &&
    resolvedPreview !== endpoint.trim() &&
    validateEndpointInput(endpoint) === null;

  async function handleLoadModels() {
    const endpointError = validateEndpointInput(endpoint);
    if (endpointError) {
      setModelsMessage(endpointError);
      return;
    }
    setModelsLoading(true);
    setModelsMessage(null);
    try {
      const ids = await fetchAvailableModels({ endpoint: endpoint.trim(), model: '', apiKey: apiKey.trim() });
      setModels(ids);
      if (!model.trim() && ids.length > 0) setModel(ids[0]);
      setModelsMessage(`Đã tải ${ids.length} model.`);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Không tải được danh sách model.';
      setModelsMessage(message);
    } finally {
      setModelsLoading(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const endpointError = validateEndpointInput(endpoint);
    if (endpointError) {
      setError(endpointError);
      return;
    }
    if (!model.trim()) {
      setError('Hãy nhập Model ID.');
      return;
    }
    setError(null);
    onSave({ endpoint: endpoint.trim(), model: model.trim(), apiKey: apiKey.trim() });
  }

  function handleClear() {
    setEndpoint('');
    setModel('');
    setApiKey('');
    setModels([]);
    setModelsMessage(null);
    setError(null);
    onClear();
  }

  return (
    <Modal
      eyebrow="AI huấn luyện viên"
      title="Kết nối LLM"
      icon={<Sparkles size={21} strokeWidth={2.2} />}
      onClose={onClose}
      footer={
        <>
          {hasSavedSettings ? (
            <button type="button" className="btn btn-ghost btn-danger-ghost" onClick={handleClear}>
              <Trash2 size={16} strokeWidth={2.2} />
              Xóa cấu hình
            </button>
          ) : (
            <span />
          )}
          <div className="modal-foot-right">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Hủy
            </button>
            <button type="submit" form="llm-settings-form" className="btn btn-primary">
              <Check size={18} strokeWidth={2.6} />
              Lưu
            </button>
          </div>
        </>
      }
    >
      <form id="llm-settings-form" className="settings-form" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="llm-endpoint" className="field-label">
            <LinkIcon size={15} strokeWidth={2.3} />
            Endpoint API
          </label>
          <input
            id="llm-endpoint"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://api.openai.com/v1/chat/completions"
            value={endpoint}
            onChange={(event) => {
              setEndpoint(event.target.value);
              setError(null);
            }}
            autoFocus
          />
          {showPreview ? (
            <p className="field-hint">Gọi tới: {resolvedPreview}</p>
          ) : (
            <p className="field-hint">
              Tương thích OpenAI. Nhập endpoint đầy đủ hoặc base URL. Nếu trang mở bằng HTTPS,
              endpoint cũng cần HTTPS.
            </p>
          )}
        </div>

        <div className="field">
          <label htmlFor="llm-model" className="field-label">
            <Sparkles size={15} strokeWidth={2.3} />
            Model ID
          </label>
          <div className="input-with-action">
            <input
              id="llm-model"
              type="text"
              list="llm-model-options"
              autoComplete="off"
              spellCheck={false}
              placeholder="gpt-4o-mini"
              value={model}
              onChange={(event) => {
                setModel(event.target.value);
                setError(null);
              }}
            />
            <datalist id="llm-model-options">
              {models.map((id) => (
                <option key={id} value={id} />
              ))}
            </datalist>
            <button
              type="button"
              className="input-action-btn"
              onClick={handleLoadModels}
              disabled={modelsLoading}
              aria-label="Lấy danh sách model từ endpoint"
              title="Lấy danh sách model"
            >
              {modelsLoading ? (
                <LoaderCircle size={18} className="spin" />
              ) : (
                <RefreshCw size={17} strokeWidth={2.2} />
              )}
            </button>
          </div>
          {modelsMessage && <p className="field-hint">{modelsMessage}</p>}
        </div>

        <div className="field">
          <label htmlFor="llm-key" className="field-label">
            <KeyRound size={15} strokeWidth={2.3} />
            API Key
          </label>
          <div className="input-with-action">
            <input
              id="llm-key"
              type={showKey ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              placeholder="sk-... (có thể để trống với endpoint nội bộ)"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
            />
            <button
              type="button"
              className="input-action-btn"
              onClick={() => setShowKey((value) => !value)}
              aria-label={showKey ? 'Ẩn API key' : 'Hiện API key'}
              title={showKey ? 'Ẩn API key' : 'Hiện API key'}
            >
              {showKey ? <EyeOff size={18} strokeWidth={2.2} /> : <Eye size={18} strokeWidth={2.2} />}
            </button>
          </div>
        </div>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <div className="privacy-note">
          <ShieldCheck size={19} strokeWidth={2.2} />
          <p>
            Gọi trực tiếp từ trình duyệt, chỉ lưu trên máy bạn. Server chỉ chạy Stockfish
            {engineName ? ` (${engineName})` : ''} và không nhận endpoint hay API key.
          </p>
        </div>
      </form>
    </Modal>
  );
}
