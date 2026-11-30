import { Redirect, Stack } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { C } from '@/lib/theme';

export default function AdminLayout() {
  const { user } = useAuth();
  if (user?.role !== 'admin') return <Redirect href="/" />;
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
      <Stack.Screen name="index" options={{ title: 'Admin' }} />
      <Stack.Screen name="contests" options={{ title: 'Manage contests' }} />
      <Stack.Screen name="contest-edit" options={{ title: 'Contest' }} />
      <Stack.Screen name="orders" options={{ title: 'Payments' }} />
      <Stack.Screen name="sessions" options={{ title: 'Tutoring sessions' }} />
      <Stack.Screen name="notify" options={{ title: "Notifications" }} />
    </Stack>
  );
}
