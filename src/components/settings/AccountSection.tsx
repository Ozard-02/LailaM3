import { useRouter } from 'expo-router';
import { LogOut } from '@/ui/icons';
import { ServicesCard } from '@/components/ServicesCard';
import { useAuthStore } from '@/stores/auth';
import { Button } from '@/ui/Button';
import { SettingRow, SettingRows, SettingsCard } from '@/ui/settings';
import { hostOf, serverBinding } from './format';

/** Server connection, services and the session action. */
export function AccountSection() {
  const router = useRouter();
  const server = useAuthStore((state) => state.server);
  const logout = useAuthStore((state) => state.logout);

  return (
    <>
      <SettingsCard title="Connection">
        <SettingRows>
          <SettingRow
            label="Server"
            value={server ? hostOf(server.url) : 'Not connected'}
            description={serverBinding(server)}
          />
          <SettingRow label="Username" value={server?.username ?? '—'} />
          <SettingRow
            label="Sign-in"
            value={server?.authMode === 'apiKey' ? 'API key' : 'Password token'}
          />
          <SettingRow
            label="Servers and networks"
            onPress={() => router.push('/(main)/servers')}
          />
          <SettingRow
            label="Devices and Segue"
            onPress={() => router.push('/devices')}
          />
          {!server?.serverType || server.serverType.toLowerCase() === 'navidrome' ? (
            <SettingRow
              label="Your listening"
              onPress={() => router.push('/(main)/stats')}
            />
          ) : null}
        </SettingRows>
      </SettingsCard>

      <ServicesCard />

      <SettingsCard
        title="Session"
        description="Signing out removes the saved session. Saved servers, downloads and settings stay on this device."
      >
        <Button
          label="Sign out"
          variant="danger"
          icon={<LogOut size={16} color="#fff" />}
          onPress={() => {
            logout();
            router.replace('/login');
          }}
        />
      </SettingsCard>
    </>
  );
}
