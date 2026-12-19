import { QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppShortcutsBridge } from '@/components/AppShortcutsBridge';
import { ShortcutLaunchBridge } from '@/components/ShortcutLaunchBridge';
import { AppStateBridge } from '@/components/AppStateBridge';
import { KeyboardBridge } from '@/components/KeyboardBridge';
import { NetworkBridge } from '@/components/NetworkBridge';
import { WebFocusStyles } from '@/components/WebFocusStyles';
import { WebServiceWorker } from '@/components/WebServiceWorker';
import { OfflineBridge } from '@/components/OfflineBridge';
import { PlayerBridge } from '@/components/PlayerBridge';
import { PlayerSourceBridge } from '@/components/PlayerSourceBridge';
import { SegueBridge } from '@/components/SegueBridge';
import { StorageRecoveryGate } from '@/components/StorageRecoveryGate';
import { WebMediaSession } from '@/components/WebMediaSession';
import { ShortcutsSheet } from '@/components/ShortcutsSheet';
import { ToastHost } from '@/components/ToastHost';
import { queryClient } from '@/services/query';
import { settingsReady } from '@/stores/settings';
import { ThemeProvider, useTheme } from '@/theme/ThemeProvider';

function AppStack() {
  const theme = useTheme();
  const modalAnimation = theme.reduceMotion ? 'none' : 'slide_from_bottom';
  return (
    <>
      <StatusBar style={theme.mode === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: theme.colors.background },
          animation: theme.reduceMotion ? 'none' : 'fade',
        }}
      >
        <Stack.Screen name="index" options={{ animation: 'none' }} />
        <Stack.Screen name="login" options={{ animation: theme.reduceMotion ? 'none' : 'fade' }} />
        <Stack.Screen
          name="multi-login"
          options={{ presentation: 'modal', animation: modalAnimation }}
        />
        <Stack.Screen name="(main)" options={{ animation: 'none' }} />
        <Stack.Screen name="player" options={{ presentation: 'modal', animation: modalAnimation }} />
        <Stack.Screen name="queue" options={{ presentation: 'modal', animation: modalAnimation }} />
        <Stack.Screen name="devices" options={{ presentation: 'modal', animation: modalAnimation }} />
        <Stack.Screen name="lyrics" options={{ presentation: 'modal', animation: modalAnimation }} />
      </Stack>
    </>
  );
}

if (Platform.OS !== 'web') {
  // Keep the native splash visible until the saved appearance is in the store.
  void SplashScreen.preventAutoHideAsync().catch(() => undefined);
}

function hideSplash() {
  if (Platform.OS === 'web') return;
  void SplashScreen.hideAsync().catch(() => undefined);
}

export default function RootLayout() {
  const [configReady, setConfigReady] = useState(false);

  useEffect(() => {
    let mounted = true;
    let settled = false;
    const finish = () => {
      if (!mounted || settled) return;
      settled = true;
      setConfigReady(true);
    };
    // A stuck storage read must not trap the app on the splash screen.
    const timeout = setTimeout(finish, 2500);
    void settingsReady.finally(finish);
    return () => {
      mounted = false;
      clearTimeout(timeout);
    };
  }, []);

  // Hide after the first themed render, not before it.
  useEffect(() => {
    if (configReady) hideSplash();
  }, [configReady]);

  if (!configReady) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <PlayerBridge />
            <WebMediaSession />
            <PlayerSourceBridge />
            <SegueBridge />
            <OfflineBridge />
            <NetworkBridge />
            <AppShortcutsBridge />
            <ShortcutLaunchBridge />
            <AppStateBridge />
            <WebServiceWorker />
            <WebFocusStyles />
            <KeyboardBridge />
            <StorageRecoveryGate>
              <AppStack />
              <ShortcutsSheet />
              <ToastHost />
            </StorageRecoveryGate>
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
