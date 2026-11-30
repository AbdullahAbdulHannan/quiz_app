import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PanelLeftOpen, SquarePen } from 'lucide-react-native';
import { MathComposer, type MathAttachment } from '@/components/MathComposer';
import { MathHistory } from '@/components/MathHistory';
import { MathInk } from '@/components/MathInk';
import { MathVisual } from '@/components/MathVisual';
import WorkedMath from '@/components/WorkedMath';
import { Button, Card, ErrorText, H1, H2, Notice, Row, Sub } from '@/components/ui';
import { ApiError, errMsg } from '@/lib/api';
import { getMathThread, MAX_MATH_IMAGE, MAX_MATH_QUESTION, solveMath, transcribeMath, type MathImage, type MathChat, type MathThread, type MathTurn } from '@/lib/mathSolver';
import { C, radius } from '@/lib/theme';

async function preparePhoto(asset: ImagePicker.ImagePickerAsset): Promise<MathImage> {
  const size = 1700;
  const context = ImageManipulator.manipulate(asset.uri);
  try {
    if (Math.max(asset.width, asset.height) > size) {
      context.resize(asset.width >= asset.height ? { width: size } : { height: size });
    }
    const rendered = await context.renderAsync();
    try {
      const { base64 } = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.86, base64: true });
      if (!base64 || base64.length > MAX_MATH_IMAGE) throw new Error('This photo is too large. Crop it to the question and try again.');
      return { mime: 'image/jpeg', base64 };
    } finally {
      rendered.release();
    }
  } finally {
    context.release();
  }
}

export default function MathSolver() {
  const [draft, setDraft] = useState('');
  const [attachment, setAttachment] = useState<MathAttachment>();
  const [busy, setBusy] = useState<'reading' | 'solving'>();
  const [picking, setPicking] = useState(false);
  const [writing, setWriting] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [error, setError] = useState('');
  const [chat, setChat] = useState<MathChat>();
  const [showHistory, setShowHistory] = useState(false);
  const [loading, setLoading] = useState<'chat' | 'earlier'>();
  const [pending, setPending] = useState<{ requestId: string; question: string }>();
  const request = useRef<AbortController | null>(null);
  const retryId = useRef<string | null>(null);
  const scrollTarget = useRef<string | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      request.current?.abort();
    };
  }, []);

  async function run(kind: 'reading' | 'solving', action: (signal: AbortSignal) => Promise<void>) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(kind);
    setError('');
    try {
      await action(controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) setError(errMsg(e));
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (mounted.current) setBusy(undefined);
      }
    }
  }

  function closeWriting() {
    setWriting(false);
    setDrawing(false);
  }

  async function readImage(image: MathImage, label: string) {
    retryId.current = null;
    setAttachment({ image, label });
    await run('reading', async (signal) => {
      const result = await transcribeMath(image, signal);
      if (signal.aborted) return;
      setAttachment({ image, label, uncertainty: result.uncertainty });
      if (result.question.trim()) {
        setDraft((current) => [current.trim(), result.question.trim()].filter(Boolean).join('\n\n').slice(0, MAX_MATH_QUESTION));
      }
    });
  }

  async function pick(camera: boolean) {
    if (picking || request.current) return;
    setPicking(true);
    setError('');
    try {
      if (camera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) throw new Error('Allow camera access in Settings, or choose a photo instead.');
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'] };
      const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled || !mounted.current) return;
      const photo = await preparePhoto(result.assets[0]);
      if (mounted.current) void readImage(photo, 'Photo attached');
    } catch (e) {
      if (mounted.current) setError(errMsg(e));
    } finally {
      if (mounted.current) setPicking(false);
    }
  }

  function solve() {
    const prompt = draft.trim();
    if (!prompt || request.current || loading) return;
    Keyboard.dismiss();
    // A retry uses the same ID until the user changes the question or attachment.
    const requestId = retryId.current ?? (Date.now().toString(36) + '-' + Math.random().toString(36).slice(2).padEnd(10, '0') + '-' + Math.random().toString(36).slice(2));
    retryId.current = requestId;
    scrollTarget.current = requestId;
    setPending({ requestId, question: prompt });
    void run('solving', async (signal) => {
      try {
        const saved = await solveMath(prompt, attachment?.image, chat?.thread, requestId, signal);
        if (signal.aborted) return;
        const prior = chat?.thread.id === saved.thread.id ? chat.turns : [];
        // Reconcile if another device added a message while this one was open.
        if ((prior.at(-1)?.position ?? 0) + 1 !== saved.turn.position || saved.thread.revision !== saved.turn.position) {
          const latest = await getMathThread(saved.thread.id).catch(() => null);
          if (signal.aborted) return;
          scrollTarget.current = latest?.turns.at(-1)?.requestId ?? saved.turn.requestId;
          setChat(latest ?? { thread: saved.thread, turns: [...prior.filter((turn) => turn.position < saved.turn.position), saved.turn] });
        } else {
          setChat({ thread: saved.thread, turns: [...prior, saved.turn] });
        }
        retryId.current = null;
        setDraft('');
        setAttachment(undefined);
      } catch (e) {
        if (!signal.aborted && e instanceof ApiError && e.code === 'thread_changed' && chat) {
          const latest = await getMathThread(chat.thread.id).catch(() => null);
          if (!signal.aborted && latest) {
            scrollTarget.current = latest.turns.at(-1)?.requestId ?? null;
            setChat(latest);
          }
        }
        throw e;
      } finally {
        if (mounted.current) setPending(undefined);
      }
    });
  }

  function newChat() {
    Keyboard.dismiss();
    setShowHistory(false);
    setChat(undefined);
    setDraft('');
    setAttachment(undefined);
    setError('');
    retryId.current = null;
    scrollTarget.current = null;
  }

  async function openChat(thread: MathThread, before?: number) {
    setShowHistory(false);
    if (before === undefined && thread.id === chat?.thread.id && thread.revision === chat.thread.revision) return;
    setLoading(before === undefined ? 'chat' : 'earlier');
    setError('');
    try {
      const result = await getMathThread(thread.id, before);
      if (!mounted.current) return;
      if (!result) throw new Error('This math chat is unavailable.');
      if (before === undefined) {
        setDraft('');
        setAttachment(undefined);
        retryId.current = null;
        scrollTarget.current = result.turns.at(-1)?.requestId ?? null;
        setChat(result);
      } else {
        setChat((current) => current?.thread.id === thread.id
          ? { ...current, turns: [...result.turns, ...current.turns] } : current);
      }
    } catch (e) {
      if (mounted.current) setError(errMsg(e));
    } finally {
      if (mounted.current) setLoading(undefined);
    }
  }

  function scrollToMessage(id: string, event: LayoutChangeEvent) {
    if (scrollTarget.current !== id) return;
    scrollTarget.current = null;
    scroll.current?.scrollTo({ y: event.nativeEvent.layout.y, animated: false });
  }

  const locked = !!busy || picking || !!loading;
  const firstTurn = chat?.turns[0];
  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'web' ? undefined : 'padding'}>
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Open math chat history" accessibilityState={{ expanded: showHistory, disabled: locked }} disabled={locked} style={styles.headerButton}
            onPress={() => { Keyboard.dismiss(); setShowHistory(true); }}>
            <PanelLeftOpen size={22} color={locked ? C.sub : C.primary} />
          </Pressable>
          <Text accessibilityRole="header" numberOfLines={1} style={styles.headerTitle}>{chat?.thread.title ?? 'Math Solver'}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="New math chat" disabled={locked} style={styles.headerButton} onPress={newChat}>
            <SquarePen size={21} color={locked ? C.sub : C.primary} />
          </Pressable>
        </View>
        <ScrollView
          ref={scroll}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          removeClippedSubviews={false}
        >
          <View style={[styles.column, styles.transcript]}>
            {!chat && !pending && !loading ? (
              <View style={styles.welcome}>
                <H1>What are you working on?</H1>
                <Sub>Ask a math question to see the answer and how to work it out.</Sub>
              </View>
            ) : null}
            {loading === 'chat' ? <Notice>Opening chat…</Notice> : null}
            {chat && firstTurn && firstTurn.position > 1 ? (
              <Button small label="Load earlier messages" variant="secondary" loading={loading === 'earlier'}
                disabled={locked} onPress={() => void openChat(chat.thread, firstTurn.position)} />
            ) : null}
            {chat?.turns.map((turn, i) => (
              <View key={turn.requestId} onLayout={(event) => scrollToMessage(turn.requestId, event)}>
                <ConversationTurn turn={turn} latest={i === chat.turns.length - 1 && !pending} />
              </View>
            ))}
            {pending ? (
              <View style={styles.turn} onLayout={(event) => scrollToMessage(pending.requestId, event)}>
                <Text style={styles.question}>{pending.question}</Text>
                <Notice>Working through your question…</Notice>
              </View>
            ) : null}
          </View>
        </ScrollView>
        <View style={styles.column}>
          <MathComposer
            value={draft}
            onChange={(value) => { retryId.current = null; setDraft(value); }}
            attachment={attachment}
            followUp={!!chat}
            error={writing ? '' : error}
            status={busy ?? (picking ? 'picking' : loading ? 'loading' : undefined)}
            onPick={(camera) => void pick(camera)}
            onWrite={() => { Keyboard.dismiss(); setError(''); setWriting(true); }}
            onRemove={() => { retryId.current = null; setAttachment(undefined); }}
            onSend={solve}
            onCancel={() => request.current?.abort()}
          />
        </View>
      </SafeAreaView>
      {showHistory ? <MathHistory active={chat?.thread.id} onClose={() => setShowHistory(false)} onNew={newChat}
        onOpen={(thread) => void openChat(thread)} /> : null}
      <Modal animationType="fade" transparent visible={writing} onRequestClose={closeWriting}>
        <SafeAreaView style={styles.overlay}>
          <View style={styles.sheet}>
            <ScrollView bounces={false} scrollEnabled={!drawing} contentContainerStyle={styles.sheetContent}>
              <Row style={styles.sheetHeader}>
                <H2>Write by hand</H2>
                <Button small label="Close" variant="ghost" onPress={closeWriting} />
              </Row>
              <ErrorText>{error}</ErrorText>
              {writing ? (
                <MathInk
                  busy={!!busy}
                  onDrawing={setDrawing}
                  onError={setError}
                  onRead={(image) => { closeWriting(); return readImage(image, 'Handwriting attached'); }}
                />
              ) : null}
            </ScrollView>
          </View>
        </SafeAreaView>
      </Modal>
    </KeyboardAvoidingView>
  );
}

function ConversationTurn({ turn, latest }: { turn: MathTurn; latest: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const solution = turn.solution;
  return (
    <View style={styles.turn}>
      <Text style={styles.question} selectable>{turn.question}</Text>
      {solution.status === 'clarify' ? <Notice tone="honey">{solution.answer}</Notice> : null}
      {solution.status === 'solved' && !latest && !expanded ? (
        <Button small label="Show worked answer" variant="secondary" onPress={() => setExpanded(true)} />
      ) : null}
      {solution.status === 'solved' && (latest || expanded) ? (
        <>
          <Card>
            {/* Deliver swipes over native equations to the enclosing chat scroll view. */}
            <View collapsable={false} pointerEvents={Platform.OS === 'web' ? 'auto' : 'none'} style={styles.lesson}>
              <WorkedMath solution={solution} fitEquations={Platform.OS !== 'web'} dom={{ matchContents: true, scrollEnabled: false }} />
            </View>
          </Card>
          {solution.visuals.map((visual, i) => <MathVisual key={i} visual={visual} />)}
          {!latest ? <Button small label="Collapse worked answer" variant="ghost" onPress={() => setExpanded(false)} /> : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 4, backgroundColor: C.bg },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, color: C.ink, fontSize: 20, fontWeight: '800' },
  scroll: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingHorizontal: 16, paddingBottom: 14 },
  column: { width: '100%', maxWidth: 744, alignSelf: 'center' },
  transcript: { paddingTop: 10, gap: 14 },
  welcome: { paddingTop: 26, gap: 6 },
  turn: { gap: 10 },
  question: {
    alignSelf: 'flex-end', maxWidth: '94%', flexShrink: 1, paddingHorizontal: 14, paddingVertical: 10,
    borderRadius: radius.lg, backgroundColor: C.primarySoft, color: C.ink, fontSize: 16, lineHeight: 22,
  },
  lesson: { width: '100%' },
  overlay: { flex: 1, padding: 16, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(20,18,43,0.42)' },
  sheet: { width: '100%', maxWidth: 520, maxHeight: '100%', backgroundColor: C.card, borderRadius: radius.lg },
  sheetContent: { padding: 16, gap: 10 },
  sheetHeader: { justifyContent: 'space-between' },
});
