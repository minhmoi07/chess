import { useState } from 'react';
import { Play, Shuffle, Swords } from 'lucide-react';
import { Modal } from './Modal';
import type { PlayLevel, PlayPreferences } from '../lib/types';

interface NewGameModalProps {
  defaults: Pick<PlayPreferences, 'side' | 'level'>;
  levels: PlayLevel[];
  onStart: (preferences: Pick<PlayPreferences, 'side' | 'level'>) => void;
  onClose: () => void;
}

const SIDE_OPTIONS: Array<{ value: PlayPreferences['side']; label: string }> = [
  { value: 'white', label: 'Trắng' },
  { value: 'random', label: 'Ngẫu nhiên' },
  { value: 'black', label: 'Đen' },
];

export function NewGameModal({ defaults, levels, onStart, onClose }: NewGameModalProps) {
  const [side, setSide] = useState<PlayPreferences['side']>(defaults.side);
  const [level, setLevel] = useState(defaults.level);

  function handleStart() {
    onStart({ side, level });
  }

  return (
    <Modal
      eyebrow="Ván mới"
      title="Chơi với Stockfish"
      icon={<Swords size={22} strokeWidth={2.2} />}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Hủy
          </button>
          <button type="button" className="btn btn-primary" onClick={handleStart}>
            <Play size={17} strokeWidth={2.4} />
            Bắt đầu
          </button>
        </>
      }
    >
      <div className="form-section">
        <p className="field-label">Bạn cầm quân</p>
        <div className="side-options" role="radiogroup" aria-label="Chọn màu quân">
          {SIDE_OPTIONS.map((option) => {
            const active = side === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                className={`side-option ${active ? 'is-selected' : ''}`}
                onClick={() => setSide(option.value)}
              >
                <span className="side-option-icon">
                  {option.value === 'random' ? (
                    <Shuffle size={24} strokeWidth={2.2} />
                  ) : (
                    <img
                      src={`/pieces/staunty/${option.value === 'white' ? 'wK' : 'bK'}.svg`}
                      alt=""
                      draggable={false}
                    />
                  )}
                </span>
                <span>{option.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="form-section">
        <p className="field-label">Độ khó</p>
        <div className="level-grid" role="radiogroup" aria-label="Chọn độ khó">
          {levels.map((item) => {
            const active = level === item.level;
            return (
              <button
                key={item.level}
                type="button"
                role="radio"
                aria-checked={active}
                className={`level-option ${active ? 'is-selected' : ''}`}
                onClick={() => setLevel(item.level)}
              >
                <span className="level-num">{item.level}</span>
                <span className="level-label">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}
