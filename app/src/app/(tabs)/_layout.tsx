import { Tabs } from 'expo-router';
import { Calculator, GraduationCap, House, Trophy, User } from 'lucide-react-native';
import { C } from '@/lib/theme';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: C.primary,
        tabBarInactiveTintColor: '#9A98B2',
        tabBarLabelStyle: { fontWeight: '600', fontSize: 12 },
        tabBarStyle: { backgroundColor: C.card, borderTopColor: C.line },
        headerStyle: { backgroundColor: C.bg },
        headerShadowVisible: false,
        headerTitleStyle: { fontWeight: '800', fontSize: 22 },
        headerTitleAlign: 'left',
        sceneStyle: { backgroundColor: C.bg },
      }}
    >
      <Tabs.Screen name="home" options={{ title: 'Home', tabBarIcon: ({ color, size }) => <House color={color} size={size} /> }} />
      <Tabs.Screen name="contests" options={{ title: 'Contests', tabBarIcon: ({ color, size }) => <Trophy color={color} size={size} /> }} />
      <Tabs.Screen name="math" options={{
        title: 'Math Solver', headerShown: false, tabBarLabel: 'Math', tabBarHideOnKeyboard: true,
        tabBarIcon: ({ color, size }) => <Calculator color={color} size={size} />,
      }} />
      <Tabs.Screen name="tutor" options={{ title: 'Tutor', tabBarIcon: ({ color, size }) => <GraduationCap color={color} size={size} /> }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: ({ color, size }) => <User color={color} size={size} /> }} />
      {/* AI chat is paused: its tab lives in src/disabled/ai.tsx. To bring it back, restore the file as
          app/(tabs)/ai.tsx and add <Tabs.Screen name="ai" .../> here (see src/disabled/README.md). */}
    </Tabs>
  );
}
