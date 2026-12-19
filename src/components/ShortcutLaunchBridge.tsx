import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { takePendingShortcut } from '@/services/pendingShortcut';
import { isServerUsable, useAuthStore } from '@/stores/auth';

/**
 * If a shortcut opened the app before sign-in, resume it once the server is
 * available instead of dropping the user on Home.
 */
export function ShortcutLaunchBridge() {
  const server = useAuthStore((state) => state.server);
  const router = useRouter();

  useEffect(() => {
    if (!server || !isServerUsable(server)) return;
    const pending = takePendingShortcut();
    if (!pending) return;
    const params: string[] = [];
    if (pending.target) params.push(`target=${encodeURIComponent(pending.target)}`);
    if (pending.id) params.push(`id=${encodeURIComponent(pending.id)}`);
    if (pending.shortcut) params.push(`shortcut=${encodeURIComponent(pending.shortcut)}`);
    router.push(`/shuffle?${params.join('&')}`);
  }, [router, server]);

  return null;
}
