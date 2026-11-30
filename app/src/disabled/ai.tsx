// AI CHAT (PAUSED). Everything below is commented out on purpose. See src/disabled/README.md to switch it back on.
// Original location: src/app/(tabs)/ai.tsx
export {};

// import React, { useCallback, useRef, useState } from 'react';
// import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
// import { SafeAreaView } from 'react-native-safe-area-context';
// import { router, useFocusEffect } from 'expo-router';
// import { Lock, SendHorizontal, Sparkles, Trash2 } from 'lucide-react-native';
// import { Body, Button, Card, IconChip, Loading, Row, Sub } from '@/components/ui';
// import { ApiError, api, errMsg } from '@/lib/api';
// import { C, radius } from '@/lib/theme';
// import type { AiStatus, ChatMsg } from '@/lib/types';
//
// interface HistoryRow {
//   id: number;
//   role: 'user' | 'assistant';
//   content: string;
// }
//
// export default function Ai() {
//   const [msgs, setMsgs] = useState<ChatMsg[] | null>(null);
//   const [status, setStatus] = useState<AiStatus | null>(null);
//   const [text, setText] = useState('');
//   const [sending, setSending] = useState(false);
//   const [notice, setNotice] = useState<{ text: string; paywall?: boolean } | null>(null);
//   const scroller = useRef<{ scrollToEnd: (o?: { animated?: boolean }) => void } | null>(null);
//
//   useFocusEffect(
//     useCallback(() => {
//       Promise.all([api<HistoryRow[]>('GET', '/ai/history'), api<AiStatus>('GET', '/ai/status')])
//         .then(([h, s]) => {
//           setMsgs(h);
//           setStatus(s);
//         })
//         .catch((e) => {
//           setNotice({ text: errMsg(e) });
//           setMsgs((v) => v ?? []);
//         });
//     }, [])
//   );
//
//   async function send() {
//     const message = text.trim();
//     if (!message || sending) return;
//     setNotice(null);
//     setSending(true);
//     setText('');
//     const tempId = `t${Date.now()}`;
//     setMsgs((m) => [...(m ?? []), { id: tempId, role: 'user', content: message }]);
//     try {
//       const r = await api<{ reply: string; status: AiStatus }>('POST', '/ai/message', { message });
//       setMsgs((m) => [...(m ?? []), { id: `a${Date.now()}`, role: 'assistant', content: r.reply }]);
//       setStatus(r.status);
//     } catch (e) {
//       setMsgs((m) => (m ?? []).filter((x) => x.id !== tempId));
//       setText(message);
//       if (e instanceof ApiError && e.code === 'subscription_required') setNotice({ text: e.message, paywall: true });
//       else setNotice({ text: errMsg(e) });
//       void api<AiStatus>('GET', '/ai/status').then(setStatus).catch(() => {});
//     } finally {
//       setSending(false);
//     }
//   }
//
//   async function clear() {
//     try {
//       await api('DELETE', '/ai/history');
//       setMsgs([]);
//     } catch (e) {
//       setNotice({ text: errMsg(e) });
//     }
//   }
//
//   if (!msgs || !status) return <Loading />;
//
//   const blocked = !status.canSend;
//   const hint = status.subscribed
//     ? `${status.dailyLeft ?? 0} messages left today`
//     : `${status.freeLeft ?? 0} free ${status.freeLeft === 1 ? 'message' : 'messages'} left`;
//
//   return (
//     <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={[]}>
//       <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
//         <Row style={{ paddingHorizontal: 16, paddingBottom: 6, justifyContent: 'space-between' }}>
//           <Sub size={13}>{hint}</Sub>
//           {msgs.length > 0 ? (
//             <Pressable onPress={clear} hitSlop={8}>
//               <Row gap={4}><Trash2 size={14} color={C.sub} /><Sub>Clear chat</Sub></Row>
//             </Pressable>
//           ) : null}
//         </Row>
//
//         <ScrollView
//           ref={(r) => {
//             scroller.current = r;
//           }}
//           contentContainerStyle={{ padding: 16, gap: 10, flexGrow: 1 }}
//           onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: true })}
//           keyboardShouldPersistTaps="handled"
//         >
//           {msgs.length === 0 ? (
//             <View style={{ alignItems: 'center', padding: 24, gap: 12 }}>
//               <IconChip icon={Sparkles} size={60} />
//               <Text style={{ fontSize: 18, fontWeight: '800', color: C.ink }}>Ask your AI tutor</Text>
//               <Text style={{ color: C.sub, textAlign: 'center' }}>Explain a concept, check your working, or get practice questions. Try: “Explain recursion with a simple example.”</Text>
//               {!status.subscribed ? <Sub>You get 3 free messages. After that you need a plan.</Sub> : null}
//             </View>
//           ) : null}
//
//           {msgs.map((m) => (
//             <View
//               key={m.id}
//               style={{
//                 alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
//                 maxWidth: '86%',
//                 backgroundColor: m.role === 'user' ? C.primary : C.card,
//                 paddingHorizontal: 14,
//                 paddingVertical: 10,
//                 borderRadius: radius.lg,
//                 borderBottomRightRadius: m.role === 'user' ? 4 : radius.lg,
//                 borderBottomLeftRadius: m.role === 'user' ? radius.lg : 4,
//               }}
//             >
//               <Text selectable style={{ color: m.role === 'user' ? '#fff' : C.ink, fontSize: 15, lineHeight: 22 }}>{m.content}</Text>
//             </View>
//           ))}
//
//           {sending ? (
//             <View style={{ alignSelf: 'flex-start', backgroundColor: C.card, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.lg }}>
//               <Text style={{ color: C.sub }}>Thinking…</Text>
//             </View>
//           ) : null}
//         </ScrollView>
//
//         {notice ? (
//           <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
//             <Card accent={notice.paywall ? C.honey : C.red}>
//               <Body size={14}>{notice.text}</Body>
//               {notice.paywall ? <Button small label="See plans" onPress={() => router.push('/plans')} /> : null}
//             </Card>
//           </View>
//         ) : null}
//
//         {blocked && !notice ? (
//           <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
//             <Card accent={C.honey}>
//               <Row><Lock size={16} color="#A86500" /><Body size={14} bold>{status.subscribed ? 'Daily limit reached' : 'Free messages used up'}</Body></Row>
//               <Sub size={14}>{status.subscribed ? 'Your messages reset tomorrow.' : 'Get a plan to keep chatting with the AI tutor.'}</Sub>
//               {!status.subscribed ? <Button small label="See plans" onPress={() => router.push('/plans')} /> : null}
//             </Card>
//           </View>
//         ) : null}
//
//         <Row style={{ padding: 12, paddingTop: 4, alignItems: 'flex-end' }} gap={8}>
//           <TextInput
//             value={text}
//             onChangeText={setText}
//             placeholder={blocked ? 'Chat locked' : 'Ask a question…'}
//             placeholderTextColor="#A5A3BA"
//             editable={!blocked}
//             multiline
//             maxLength={4000}
//             style={{
//               flex: 1,
//               maxHeight: 120,
//               backgroundColor: C.card,
//               borderWidth: 1,
//               borderColor: C.line,
//               borderRadius: 22,
//               paddingHorizontal: 16,
//               paddingVertical: 11,
//               fontSize: 16,
//               color: C.ink,
//             }}
//           />
//           <Pressable
//             onPress={send}
//             disabled={!text.trim() || sending || blocked}
//             style={{
//               width: 46,
//               height: 46,
//               borderRadius: 23,
//               backgroundColor: C.primary,
//               alignItems: 'center',
//               justifyContent: 'center',
//               opacity: !text.trim() || sending || blocked ? 0.4 : 1,
//             }}
//           >
//             <SendHorizontal size={20} color="#fff" />
//           </Pressable>
//         </Row>
//       </KeyboardAvoidingView>
//     </SafeAreaView>
//   );
// }
//
