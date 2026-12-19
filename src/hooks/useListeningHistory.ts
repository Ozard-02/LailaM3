import { useCallback, useEffect, useRef, useState } from 'react';
import { NavidromeError } from '@/core/navidrome/api';
import { serverKey } from '@/core/queryKeys';
import { mergePreciseSessions } from '@/core/stats/precise';
import type { StatsPeriod, StatsPlay } from '@/core/stats/types';
import {
  HistoryUnsupportedError,
  loadHistory,
  type HistoryProgress,
} from '@/services/navidromeHistory';
import { PasswordRequiredError } from '@/services/navidromeAuth';
import {
  loadPreciseSessions,
  PreciseStatsUnavailableError,
} from '@/services/segueStats';
import { useAuthStore } from '@/stores/auth';
import { useSegueStore } from '@/stores/segue';

export type ListeningHistoryState =
  | { status: 'idle' }
  | { status: 'loading'; progress: HistoryProgress | null }
  | { status: 'needs-password'; error: string | null }
  | { status: 'unsupported' }
  | {
      status: 'ready';
      plays: StatsPlay[];
      truncated: boolean;
      /** A hub advertised stats but the query failed; scrobbles still show. */
      preciseError: boolean;
    }
  | { status: 'error'; message: string };

function messageFor(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Could not load your listening history.';
}

/**
 * Interactive history loader. It deliberately is not a React Query hook: the
 * one-time password sheet is part of the flow, and a 401 can turn a query into
 * a prompt instead of a retry loop.
 */
export function useListeningHistory(period: StatsPeriod) {
  const server = useAuthStore((state) => state.server);
  const remember = useAuthStore((state) => state.remember);
  const hubStats = useSegueStore((state) => state.hub?.stats === true);
  const [state, setState] = useState<ListeningHistoryState>({ status: 'idle' });
  const passwordRef = useRef<string | undefined>(undefined);
  const passwordServerRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(
    async (password?: string) => {
      if (!server) {
        setState({ status: 'idle' });
        return;
      }
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setState({ status: 'loading', progress: null });

      try {
        const result = await loadHistory(
          server,
          { from: period.from, to: period.to },
          {
            remember,
            password,
            signal: controller.signal,
            onProgress: (progress) => {
              if (!controller.signal.aborted) {
                setState({ status: 'loading', progress });
              }
            },
          },
        );

        let plays: StatsPlay[] = result.plays;
        let preciseError = false;

        if (hubStats && !controller.signal.aborted) {
          try {
            const precise = await loadPreciseSessions(
              { from: period.from, to: period.to },
              { signal: controller.signal },
            );
            if (!controller.signal.aborted && precise.length > 0) {
              plays = mergePreciseSessions(result.plays, precise).plays;
            }
          } catch (error) {
            if (controller.signal.aborted) return;
            // A disconnected hub is not a stats failure: scrobble history is
            // still complete for play counts. A real query error is surfaced
            // as a soft note on the screen.
            preciseError = !(error instanceof PreciseStatsUnavailableError);
          }
        }

        if (!controller.signal.aborted) {
          setState({
            status: 'ready',
            plays,
            truncated: result.truncated,
            preciseError,
          });
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof PasswordRequiredError) {
          setState({ status: 'needs-password', error: null });
          return;
        }
        if (error instanceof HistoryUnsupportedError) {
          setState({ status: 'unsupported' });
          return;
        }
        if (error instanceof NavidromeError && error.status === 401) {
          setState({ status: 'needs-password', error: messageFor(error) });
          return;
        }
        setState({ status: 'error', message: messageFor(error) });
      }
    },
    [server, remember, period.from, period.to, hubStats],
  );

  useEffect(() => {
    const key = server ? serverKey(server) : null;
    if (passwordServerRef.current !== key) {
      passwordServerRef.current = key;
      passwordRef.current = undefined;
    }
    void load(passwordRef.current);
    return () => {
      abortRef.current?.abort();
    };
  }, [load, server]);

  const submitPassword = useCallback(
    (password: string) => {
      passwordRef.current = password;
      void load(password);
    },
    [load],
  );

  const retry = useCallback(() => {
    void load(passwordRef.current);
  }, [load]);

  const clearPassword = useCallback(() => {
    passwordRef.current = undefined;
  }, []);

  return { state, submitPassword, retry, clearPassword };
}
