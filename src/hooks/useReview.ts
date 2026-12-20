import { useCallback, useEffect, useRef, useState } from 'react';
import type { EngineClient } from '../lib/engineClient';
import { isAbort } from '../lib/engineClient';
import type { Orientation, ReviewGame, ReviewSummary, ReviewedMove } from '../lib/types';

export type ReviewStatus = 'running' | 'done' | 'error';

export interface ReviewSession {
  id: number;
  pgn: string;
  depth: number;
  status: ReviewStatus;
  error: string | null;
  game: ReviewGame | null;
  engine: { name: string; depth: number; multipv: number } | null;
  totalPlies: number;
  reviewed: Record<number, ReviewedMove>;
  summary: ReviewSummary | null;
  selectedPly: number;
  orientation: Orientation;
  userNavigated: boolean;
  importOpen: boolean;
}

export interface ReviewStartOptions {
  orientation?: Orientation;
  importOpen?: boolean;
}

export interface ReviewController {
  session: ReviewSession | null;
  startReview: (pgn: string, depth: number, options?: ReviewStartOptions) => void;
  retry: () => void;
  openImport: () => void;
  closeImport: () => void;
  selectPly: (ply: number) => void;
  stepPrev: () => void;
  stepNext: () => void;
  goFirst: () => void;
  goLast: () => void;
  flip: () => void;
}

export function useReview(engine: EngineClient): ReviewController {
  const [session, setSession] = useState<ReviewSession | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const tokenRef = useRef(0);

  useEffect(() => {
    return () => {
      tokenRef.current += 1;
      abortRef.current?.abort();
    };
  }, []);

  const startReview = useCallback(
    (pgn: string, depth: number, options: ReviewStartOptions = {}) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const token = ++tokenRef.current;

      setSession({
        id: token,
        pgn,
        depth,
        status: 'running',
        error: null,
        game: null,
        engine: null,
        totalPlies: 0,
        reviewed: {},
        summary: null,
        selectedPly: 0,
        orientation: options.orientation ?? 'white',
        userNavigated: false,
        importOpen: options.importOpen ?? false,
      });

      void engine
        .review(
          pgn,
          depth,
          {
            onStart: (data) => {
              if (tokenRef.current !== token) return;
              setSession((current) =>
                current
                  ? {
                      ...current,
                      game: data.game,
                      engine: data.engine,
                      totalPlies: data.totalPlies,
                    }
                  : current,
              );
            },
            onMove: (move) => {
              if (tokenRef.current !== token) return;
              setSession((current) =>
                current
                  ? { ...current, reviewed: { ...current.reviewed, [move.ply]: move } }
                  : current,
              );
            },
            onSummary: (summary) => {
              if (tokenRef.current !== token) return;
              setSession((current) => {
                if (!current) return current;
                const total = current.game?.moves.length ?? current.totalPlies;
                const nextPly =
                  !current.userNavigated && summary.keyMomentPly !== null
                    ? Math.max(0, Math.min(total, summary.keyMomentPly))
                    : current.selectedPly;
                return {
                  ...current,
                  summary,
                  status: 'done',
                  selectedPly: nextPly,
                };
              });
            },
          },
          controller.signal,
        )
        .then(() => {
          if (tokenRef.current !== token) return;
          setSession((current) =>
            current && current.status === 'running'
              ? { ...current, status: current.summary ? 'done' : current.status }
              : current,
          );
        })
        .catch((error: unknown) => {
          if (isAbort(error) || tokenRef.current !== token) return;
          const message =
            error instanceof Error ? error.message : 'Không phân tích được ván đấu. Vui lòng thử lại.';
          setSession((current) =>
            current ? { ...current, status: 'error', error: message } : current,
          );
        });
    },
    [engine],
  );

  const retry = useCallback(() => {
    if (!session) return;
    startReview(session.pgn, session.depth, {
      orientation: session.orientation,
      importOpen: false,
    });
  }, [session, startReview]);

  const openImport = useCallback(() => {
    setSession((current) => (current ? { ...current, importOpen: true } : current));
  }, []);

  const closeImport = useCallback(() => {
    setSession((current) => (current ? { ...current, importOpen: false } : current));
  }, []);

  const selectPly = useCallback((ply: number) => {
    setSession((current) => {
      if (!current?.game) return current;
      const total = current.game.moves.length;
      const clamped = Math.max(0, Math.min(total, ply));
      return {
        ...current,
        selectedPly: clamped,
        userNavigated: true,
        importOpen: false,
      };
    });
  }, []);

  const stepBy = useCallback((delta: number) => {
    setSession((current) => {
      if (!current?.game) return current;
      const total = current.game.moves.length;
      const next = Math.max(0, Math.min(total, current.selectedPly + delta));
      if (next === current.selectedPly) return current;
      return { ...current, selectedPly: next, userNavigated: true };
    });
  }, []);

  const stepPrev = useCallback(() => stepBy(-1), [stepBy]);
  const stepNext = useCallback(() => stepBy(1), [stepBy]);

  const goFirst = useCallback(() => {
    setSession((current) =>
      current?.game ? { ...current, selectedPly: 0, userNavigated: true } : current,
    );
  }, []);

  const goLast = useCallback(() => {
    setSession((current) =>
      current?.game
        ? {
            ...current,
            selectedPly: current.game.moves.length,
            userNavigated: true,
          }
        : current,
    );
  }, []);

  const flip = useCallback(() => {
    setSession((current) =>
      current
        ? { ...current, orientation: current.orientation === 'white' ? 'black' : 'white' }
        : current,
    );
  }, []);

  return {
    session,
    startReview,
    retry,
    openImport,
    closeImport,
    selectPly,
    stepPrev,
    stepNext,
    goFirst,
    goLast,
    flip,
  };
}
