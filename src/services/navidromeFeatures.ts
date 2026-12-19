import type { ServerConfig } from '@/core/models';
import { serverKey } from '@/core/servers/switch';
import { getOpenSubsonicExtensions } from '@/core/subsonic/client';

const cache = new Map<string, Promise<Set<string>>>();

function versionAtLeast(version: string | undefined, major: number, minor: number): boolean {
  if (!version) return true;
  const match = /^(\d+)\.(\d+)/.exec(version);
  if (!match) return true;
  const currentMajor = Number(match[1]);
  const currentMinor = Number(match[2]);
  return currentMajor > major || (currentMajor === major && currentMinor >= minor);
}

/**
 * OpenSubsonic extensions for one server. The result is cached for the
 * session; a failed probe is not cached so the next play can retry. Non-
 * Navidrome servers return an empty set without a request.
 */
export function navidromeFeatures(server: ServerConfig): Promise<Set<string>> {
  if (server.serverType?.toLowerCase() !== 'navidrome') {
    return Promise.resolve(new Set<string>());
  }

  const key = serverKey(server);
  const hit = cache.get(key);
  if (hit) return hit;

  const promise = getOpenSubsonicExtensions(server)
    .then((names) => {
      const set = new Set(names);
      cache.set(key, Promise.resolve(set));
      return set;
    })
    .catch(() => {
      cache.delete(key);
      return new Set<string>();
    });
  cache.set(key, promise);
  return promise;
}

/**
 * `playbackReport` arrived in Navidrome 0.62. The version gate avoids a probe
 * on known-old servers; an unknown version still checks the extension list.
 */
export async function supportsPlaybackReport(server: ServerConfig): Promise<boolean> {
  if (server.serverType?.toLowerCase() !== 'navidrome') return false;
  if (!versionAtLeast(server.serverVersion, 0, 62)) return false;
  const features = await navidromeFeatures(server);
  return features.has('playbackReport');
}

export function clearNavidromeFeatures(): void {
  cache.clear();
}
