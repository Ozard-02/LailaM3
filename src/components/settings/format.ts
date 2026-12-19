import type { ServerConfig } from '@/core/models';
import { CELLULAR_NETWORK } from '@/ports/network';

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function serverBinding(server: ServerConfig | null | undefined): string | undefined {
  if (!server) return undefined;
  if (!server.network) return 'Any network';
  if (server.network === CELLULAR_NETWORK) return 'Bound to cellular';
  return `Bound to ${server.network}`;
}
