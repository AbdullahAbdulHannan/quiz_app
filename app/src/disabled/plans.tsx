// AI CHAT (PAUSED). Everything below is commented out on purpose. See src/disabled/README.md to switch it back on.
// Original location: src/app/plans.tsx
export {};

// import React, { useCallback, useState } from 'react';
// import { router, useFocusEffect } from 'expo-router';
// import { Sparkles } from 'lucide-react-native';
// import { Badge, Body, Button, Card, ErrorText, IconChip, Loading, Notice, Row, Screen, Sub } from '@/components/ui';
// import { api, errMsg } from '@/lib/api';
// import { fmtDate, pkr, usd } from '@/lib/format';
// import { C } from '@/lib/theme';
// import type { PlansResponse, Subscription } from '@/lib/types';
//
// export default function Plans() {
//   const [data, setData] = useState<PlansResponse | null>(null);
//   const [sub, setSub] = useState<Subscription | null>(null);
//   const [error, setError] = useState('');
//
//   useFocusEffect(
//     useCallback(() => {
//       Promise.all([api<PlansResponse>('GET', '/pay/plans'), api<Subscription>('GET', '/pay/subscription')])
//         .then(([p, s]) => {
//           setData(p);
//           setSub(s);
//         })
//         .catch((e) => setError(errMsg(e)));
//     }, [])
//   );
//
//   if (!data) return error ? <Screen><ErrorText>{error}</ErrorText></Screen> : <Loading />;
//   const best = data.plans[data.plans.length - 1]?.id;
//
//   return (
//     <Screen>
//       <Card accent={C.primary}>
//         <Row>
//           <IconChip icon={Sparkles} />
//           <Body bold>Unlock the AI Tutor</Body>
//         </Row>
//         <Sub size={14}>Ask anything, any time. Step-by-step explanations, practice questions and quick doubt clearing. Contests stay free.</Sub>
//       </Card>
//
//       {sub?.active && sub.expiresAt ? <Notice tone="green">Your plan is active until {fmtDate(sub.expiresAt)}. Buying again adds time on top.</Notice> : null}
//
//       {data.plans.map((p) => (
//         <Card key={p.id} accent={p.id === best ? C.honey : C.primary}>
//           <Row style={{ justifyContent: 'space-between' }}>
//             <Body size={17} bold>{p.months} months</Body>
//             {p.id === best ? <Badge label="Best value" tone="honey" /> : null}
//           </Row>
//           <Row gap={10}>
//             <Body size={24} bold>{pkr(p.price_pkr)}</Body>
//             <Sub>or {usd(p.price_usd)}</Sub>
//           </Row>
//           <Sub>{p.daily_messages} AI messages per day · about {pkr(Math.round(p.price_pkr / p.months))} a month</Sub>
//           <Button label="Choose plan" onPress={() => router.push({ pathname: '/checkout', params: { kind: 'plan', refId: p.id } })} />
//         </Card>
//       ))}
//     </Screen>
//   );
// }
//
