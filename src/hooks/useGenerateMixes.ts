import { useCallback, useEffect, useRef, useState } from 'react';
import { NavidromeError } from '@/core/navidrome/api';
import { HistoryUnsupportedError } from '@/services/navidromeHistory';
import { PasswordRequiredError } from '@/services/navidromeAuth';
import {
  generateMixPlaylists,
  type GenerateMixesResult,
} from '@/services/mixPlaylists';
import { invalidatePlaylistQueries } from '@/services/query';
import { useAuthStore } from '@/stores/auth';

export type MixGenerationState =
  | 'idle'
  | 'loading'
  | 'needs-password'
  | 'ready'
  | 'error';

/**
 * Interactive “Generate mixes” flow. History needs the native JWT, so the
 * password sheet is part of the state machine; playlist writes use the normal
 * Subsonic credentials.
 */
export function useGenerateMixes() {
  const server = useAuthStore((state) => state.server);
  const remember = useAuthStore((state) => state.remember);
  const [state, setState] = useState<MixGenerationState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<GenerateMixesResult | null>(null);
  const passwordRef = useRef<string | undefined>(undefined);
  const abortRef = useRef<AbortController | null>(null);

  const generate = useCallback(
    async (password?: string) => {
      if (!server) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setState('loading');
      setError(null);
      setResult(null);
      setProgress('Reading your history…');

      try {
        const generated = await generateMixPlaylists(server, {
          remember,
          password,
          signal: controller.signal,
          onProgress: (message) => {
            if (!controller.signal.aborted) setProgress(message);
          },
        });
        if (controller.signal.aborted) return;
        if (generated.plans.length === 0) {
          setState('error');
          setError('Not enough listening history for a mood mix yet.');
          setProgress(null);
          return;
        }
        invalidatePlaylistQueries();
        setResult(generated);
        setState('ready');
        setProgress(null);
      } catch (cause) {
        if (controller.signal.aborted) return;
        setProgress(null);
        if (cause instanceof PasswordRequiredError) {
          setState('needs-password');
          setError(null);
          return;
        }
        if (cause instanceof NavidromeError && cause.status === 401) {
          setState('needs-password');
          setError(cause.message);
          return;
        }
        if (cause instanceof HistoryUnsupportedError) {
          setState('error');
          setError(cause.message);
          return;
        }
        setState('error');
        setError(
          cause instanceof Error
            ? cause.message
            : 'Could not generate the mood mixes.',
        );
      }
    },
    [server, remember],
  );

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const submitPassword = useCallback(
    (password: string) => {
      passwordRef.current = password;
      void generate(password);
    },
    [generate],
  );

  const retry = useCallback(() => {
    void generate(passwordRef.current);
  }, [generate]);

  const clearPassword = useCallback(() => {
    passwordRef.current = undefined;
  }, []);

  return {
    state,
    error,
    progress,
    result,
    generate,
    submitPassword,
    retry,
    clearPassword,
  };
}
