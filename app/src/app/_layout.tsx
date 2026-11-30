import React, { useEffect } from 'react';
import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '@/lib/auth';
import { Loading } from '@/components/ui';
import { C } from '@/lib/theme';
import { onNotificationTap, registerForPush, setupNotifications } from '@/lib/notifications';

function Gate() {
  const { user, loading } = useAuth();
  const uid = user?.id;
  useEffect(() => {
    void setupNotifications();
  }, []);
  useEffect(() => {
    if (!uid) return;
    void registerForPush();
    return onNotificationTap((url) => router.push(url as never));
  }, [uid]);
  if (loading) return <Loading />;
  return (
    <Stack
      screenOptions={{
        headerTintColor: C.ink,
        headerStyle: { backgroundColor: C.bg },
        headerShadowVisible: false,
        headerTitleStyle: { fontWeight: '700' },
        contentStyle: { backgroundColor: C.bg },
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Protected guard={!!user}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="contest/[id]" options={{ title: 'Contest' }} />
        <Stack.Screen name="book" options={{ title: 'Book a session' }} />
        <Stack.Screen name="checkout" options={{ title: 'Checkout' }} />
        <Stack.Screen name="certificate/[id]" options={{ title: 'Certificate' }} />
        {/* AI Tutor plans screen is paused: see src/disabled/README.md */}
        <Stack.Screen name="admin" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!user}>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function Root() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AuthProvider>
          <StatusBar style="dark" />
          <Gate />
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
