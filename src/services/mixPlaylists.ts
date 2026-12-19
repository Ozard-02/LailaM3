import type { ServerConfig } from '@/core/models';
import { buildMixPlan, type MixPlan, type MixPlay } from '@/core/playlist/mixPlan';
import { mixMood, withMixTagHidden } from '@/core/playlist/mixes';
import {
  createPlaylist,
  deletePlaylist,
  getPlaylist,
  getPlaylists,
  updatePlaylist,
} from '@/core/subsonic/client';
import { logger } from '@/core/utils/logger';
import { mergePreciseSessions } from '@/core/stats/precise';
import { loadHistory } from './navidromeHistory';
import { loadPreciseSessions } from './segueStats';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface GenerateMixesOptions {
  remember: boolean;
  password?: string;
  signal?: AbortSignal;
  onProgress?: (message: string) => void;
}

export interface GenerateMixesResult {
  plans: MixPlan[];
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  failed: string[];
}

function commentFor(existing: string | undefined, plan: MixPlan): string {
  // Strip the previous generator description as well as the tag so a refresh
  // does not accumulate the same sentence in the comment.
  const cleaned = withMixTagHidden(existing)
    .split(plan.description)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return [cleaned, plan.description, plan.tag].filter(Boolean).join(' ');
}

/**
 * Build the mood mix plan from the last year of scrobble history and write it
 * to ordinary Navidrome playlists. Existing tagged playlists are updated in
 * place; a name collision with an untagged user playlist is left untouched.
 *
 * The caller owns the password prompt: `loadHistory` throws
 * `PasswordRequiredError` when the native session is missing.
 */
export async function generateMixPlaylists(
  server: ServerConfig,
  options: GenerateMixesOptions,
): Promise<GenerateMixesResult> {
  const now = Date.now();
  options.onProgress?.('Reading your history…');
  const history = await loadHistory(
    server,
    { from: now - 365 * DAY_MS, to: now },
    {
      remember: options.remember,
      password: options.password,
      signal: options.signal,
    },
  );
  let plays: MixPlay[] = history.plays;
  options.onProgress?.('Adding precise playback…');
  try {
    const precise = await loadPreciseSessions(
      { from: now - 365 * DAY_MS, to: now },
      { signal: options.signal },
    );
    if (precise.length > 0) {
      plays = mergePreciseSessions(history.plays, precise).plays.filter(
        (play) => play.countsAsPlay !== false,
      );
    }
  } catch {
    if (options.signal?.aborted) throw new Error('Request cancelled.');
    // The hub is optional; scrobble history still produces the mixes.
  }
  const plans = buildMixPlan(plays, now);
  if (plans.length === 0) {
    return {
      plans: [],
      created: 0,
      updated: 0,
      unchanged: 0,
      skipped: 0,
      failed: [],
    };
  }

  options.onProgress?.('Writing mixes…');
  const existing = await getPlaylists(server, options.signal);
  const tagged = new Map<string, (typeof existing)[number]>();
  for (const playlist of existing) {
    const mood = mixMood(playlist);
    if (mood && !tagged.has(mood)) tagged.set(mood, playlist);
  }

  let created = 0;
  let updated = 0;
  let unchanged = 0;
  let skipped = 0;
  const failed: string[] = [];

  for (const plan of plans) {
    if (options.signal?.aborted) throw new Error('Request cancelled.');
    const current = tagged.get(plan.key);
    try {
      if (current) {
        if (current.readonly) {
          skipped += 1;
          continue;
        }
        const full = await getPlaylist(server, current.id, options.signal);
        const currentIds = (full.songs ?? []).map((song) => song.id);
        const targetIds = plan.tracks.map((track) => track.id);
        const sameTracks =
          currentIds.length === targetIds.length &&
          currentIds.every((id, index) => id === targetIds[index]);
        const nextComment = commentFor(current.comment, plan);
        let changed = false;
        if (!sameTracks) {
          if (currentIds.length > 0) {
            await updatePlaylist(
              server,
              current.id,
              { songIndexToRemove: currentIds.map((_, index) => index) },
              options.signal,
            );
          }
          if (targetIds.length > 0) {
            await updatePlaylist(
              server,
              current.id,
              { songIdToAdd: targetIds },
              options.signal,
            );
          }
          changed = true;
        }
        if (nextComment !== (current.comment ?? '')) {
          await updatePlaylist(
            server,
            current.id,
            { comment: nextComment },
            options.signal,
          );
          changed = true;
        }
        if (changed) updated += 1;
        else unchanged += 1;
      } else {
        // Never claim a user playlist that happens to use the same name.
        if (existing.some((playlist) => playlist.name === plan.name && !mixMood(playlist))) {
          skipped += 1;
          continue;
        }
        const result = await createPlaylist(
          server,
          { name: plan.name, songIds: plan.tracks.map((track) => track.id) },
          options.signal,
        );
        if (!result?.id) {
          skipped += 1;
          continue;
        }
        try {
          await updatePlaylist(
            server,
            result.id,
            { comment: commentFor(undefined, plan) },
            options.signal,
          );
        } catch (error) {
          // Do not leave an untagged duplicate behind if the tag write fails.
          await deletePlaylist(server, result.id, options.signal).catch(() => undefined);
          throw error;
        }
        created += 1;
      }
    } catch (error) {
      if (options.signal?.aborted) throw error;
      logger.warn('Could not write a mood mix', {
        plan: plan.key,
        error: error instanceof Error ? error.name : typeof error,
      });
      failed.push(plan.name);
    }
  }

  options.onProgress?.('Mixes updated');
  return { plans, created, updated, unchanged, skipped, failed };
}
