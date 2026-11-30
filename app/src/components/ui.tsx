import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { LucideIcon } from 'lucide-react-native';
import { C, radius, shadow } from '@/lib/theme';

export function Screen({
  children,
  scroll = true,
  onRefresh,
  refreshing = false,
  edges = ['bottom'],
  pad = true,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
  edges?: ('top' | 'bottom')[];
  pad?: boolean;
}) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={edges}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={[{ gap: 14 }, pad && { padding: 16, paddingBottom: 40 }]}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.primary} /> : undefined}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Card({
  children,
  accent,
  style,
  onPress,
}: {
  children: React.ReactNode;
  accent?: string;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
}) {
  const inner = (
    <View style={[s.card, style]}>
      {accent ? <View style={[s.accent, { backgroundColor: accent }]} /> : null}
      <View style={{ padding: 16, paddingLeft: accent ? 20 : 16, gap: 8 }}>{children}</View>
    </View>
  );
  return onPress ? (
    <Pressable onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
      {inner}
    </Pressable>
  ) : (
    inner
  );
}

export function H1({ children }: { children: React.ReactNode }) {
  return <Text style={s.h1}>{children}</Text>;
}
export function H2({ children }: { children: React.ReactNode }) {
  return <Text style={s.h2}>{children}</Text>;
}
export function Body({ children, color, size = 15, bold }: { children: React.ReactNode; color?: string; size?: number; bold?: boolean }) {
  return <Text style={{ color: color ?? C.ink, fontSize: size, lineHeight: size * 1.4, fontWeight: bold ? '700' : '400' }}>{children}</Text>;
}
export function Sub({ children, size = 13 }: { children: React.ReactNode; size?: number }) {
  return <Text style={{ color: C.sub, fontSize: size, lineHeight: size * 1.4 }}>{children}</Text>;
}

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
export function Button({
  label,
  onPress,
  variant = 'primary',
  loading,
  disabled,
  icon: Icon,
  small,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: Variant;
  loading?: boolean;
  disabled?: boolean;
  icon?: LucideIcon;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const bg = { primary: C.primary, secondary: C.primarySoft, danger: C.redSoft, ghost: 'transparent', success: C.green }[variant];
  const fg = { primary: '#fff', secondary: C.primary, danger: C.red, ghost: C.primary, success: '#fff' }[variant];
  const off = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [
        s.btn,
        { backgroundColor: bg, opacity: off ? 0.5 : pressed ? 0.85 : 1, paddingVertical: small ? 9 : 14, paddingHorizontal: small ? 14 : 18 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {Icon ? <Icon size={small ? 16 : 18} color={fg} /> : null}
          <Text style={{ color: fg, fontWeight: '700', fontSize: small ? 14 : 16 }}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

export function Field({ label, hint, ...p }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        placeholderTextColor="#A5A3BA"
        {...p}
        style={[s.input, p.multiline && { minHeight: 90, textAlignVertical: 'top' }, p.style]}
      />
      {hint ? <Sub>{hint}</Sub> : null}
    </View>
  );
}

export function IconChip({ icon: Icon, color = C.primary, bg = C.primarySoft, size = 40 }: { icon: LucideIcon; color?: string; bg?: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 3, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Icon size={size * 0.5} color={color} />
    </View>
  );
}

type Tone = 'primary' | 'green' | 'honey' | 'red' | 'blue' | 'gray';
const tones: Record<Tone, [string, string]> = {
  primary: [C.primary, C.primarySoft],
  green: [C.green, C.greenSoft],
  honey: ['#A86500', C.honeySoft],
  red: [C.red, C.redSoft],
  blue: [C.blue, C.blueSoft],
  gray: [C.sub, '#EEEDF5'],
};
export function Badge({ label, tone = 'gray' }: { label: string; tone?: Tone }) {
  const [fg, bg] = tones[tone];
  return (
    <View style={{ backgroundColor: bg, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, alignSelf: 'flex-start' }}>
      <Text style={{ color: fg, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={{
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: radius.pill,
        backgroundColor: active ? C.primary : C.card,
        borderWidth: 1,
        borderColor: active ? C.primary : C.line,
      }}
    >
      <Text style={{ color: active ? '#fff' : C.ink, fontWeight: '600', fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

export function Row({ children, gap = 10, style }: { children: React.ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

export function ErrorText({ children }: { children?: string }) {
  if (!children) return null;
  return (
    <View style={{ backgroundColor: C.redSoft, padding: 12, borderRadius: radius.sm }}>
      <Text style={{ color: C.red, fontSize: 14 }}>{children}</Text>
    </View>
  );
}

export function Notice({ children, tone = 'blue' }: { children: React.ReactNode; tone?: Tone }) {
  const [fg, bg] = tones[tone];
  return (
    <View style={{ backgroundColor: bg, padding: 12, borderRadius: radius.sm }}>
      <Text style={{ color: fg, fontSize: 14, lineHeight: 20 }}>{children}</Text>
    </View>
  );
}

export function Empty({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text?: string }) {
  return (
    <View style={{ alignItems: 'center', padding: 32, gap: 10 }}>
      <IconChip icon={Icon} size={56} />
      <Text style={{ fontSize: 17, fontWeight: '700', color: C.ink }}>{title}</Text>
      {text ? <Text style={{ color: C.sub, textAlign: 'center' }}>{text}</Text> : null}
    </View>
  );
}

export function Loading() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg, padding: 40 }}>
      <ActivityIndicator size="large" color={C.primary} />
    </View>
  );
}

export function Divider() {
  return <View style={{ height: 1, backgroundColor: C.line }} />;
}

const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: radius.lg, overflow: 'hidden', ...shadow },
  accent: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 5 },
  h1: { fontSize: 26, fontWeight: '800', color: C.ink, letterSpacing: -0.4 },
  h2: { fontSize: 18, fontWeight: '700', color: C.ink },
  btn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
  label: { fontSize: 13, fontWeight: '600', color: C.sub },
  input: {
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: C.ink,
  },
});
