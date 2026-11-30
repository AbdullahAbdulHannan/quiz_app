import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PanelLeftClose, SquarePen } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, ErrorText, Sub } from '@/components/ui';
import { errMsg } from '@/lib/api';
import { listMathThreads, MATH_HISTORY_PAGE_SIZE, type MathThread } from '@/lib/mathSolver';
import { C, radius } from '@/lib/theme';

const DRAWER_MAX_WIDTH = 340;

export function MathHistory({ active, onClose, onNew, onOpen }: {
  active?: string;
  onClose: () => void;
  onNew: () => void;
  onOpen: (thread: MathThread) => void;
}) {
  const [threads, setThreads] = useState<MathThread[]>([]);
  const [offset, setOffset] = useState(0);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState({ offset: 0 });
  const [entrance] = useState(() => new Animated.Value(0));

  useEffect(() => {
    let active = true;
    void listMathThreads(page.offset).then((rows) => {
      if (!active) return;
      setThreads((current) => page.offset === 0 ? rows : [...current, ...rows.filter((row) => !current.some(({ id }) => id === row.id))]);
      setOffset(page.offset + rows.length);
      setMore(rows.length === MATH_HISTORY_PAGE_SIZE);
    }).catch((e: unknown) => {
      if (active) setError(errMsg(e));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [page]);

  function load() {
    setLoading(true);
    setError('');
    setPage({ offset });
  }

  const slideIn = useCallback(() => {
    Animated.timing(entrance, { toValue: 1, duration: 200, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [entrance]);

  return (
    <Modal transparent visible statusBarTranslucent navigationBarTranslucent onShow={slideIn} onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={styles.scrim} onPress={onClose} accessible={false} focusable={false} />
        <Animated.View accessibilityViewIsModal style={[styles.drawer, {
          transform: [{ translateX: entrance.interpolate({ inputRange: [0, 1], outputRange: [-DRAWER_MAX_WIDTH, 0] }) }],
        }]}>
          <SafeAreaView style={styles.content} edges={['top', 'left', 'bottom']}>
            <View style={styles.header}>
              <Text accessibilityRole="header" style={styles.heading}>Math chats</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close math chat history" style={styles.close} onPress={onClose}>
                <PanelLeftClose size={22} color={C.ink} />
              </Pressable>
            </View>
            <Button label="New chat" icon={SquarePen} variant="secondary" onPress={onNew} />
            <ErrorText>{error}</ErrorText>
            <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
              {!loading && !error && threads.length === 0 ? <Sub>Your saved chats will appear here.</Sub> : null}
              {threads.map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: item.id === active }}
                  onPress={() => onOpen(item)}
                  style={({ pressed }) => [styles.thread, item.id === active && styles.selected, pressed && styles.pressed]}
                >
                  <Text numberOfLines={2} style={styles.title}>{item.title}</Text>
                </Pressable>
              ))}
              {loading ? <ActivityIndicator color={C.primary} accessibilityLabel="Loading math chats" /> : null}
              {!loading && (more || error) ? <Button small label={error ? 'Retry' : 'Load more chats'} variant="secondary" onPress={load} /> : null}
            </ScrollView>
          </SafeAreaView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1 },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(20,18,43,0.42)' },
  drawer: { flex: 1, width: '86%', maxWidth: DRAWER_MAX_WIDTH, backgroundColor: C.bg, borderRightWidth: 1, borderColor: C.line },
  content: { flex: 1, gap: 12, paddingHorizontal: 14, paddingTop: 8 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  heading: { flex: 1, color: C.ink, fontSize: 20, fontWeight: '800' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  list: { flex: 1 },
  listContent: { gap: 4, paddingBottom: 12 },
  thread: { minHeight: 46, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.md },
  selected: { backgroundColor: C.primarySoft },
  pressed: { opacity: 0.65 },
  title: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: C.ink },
});
