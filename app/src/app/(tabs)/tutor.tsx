import React, { useCallback, useState } from 'react';
import { SessionJoin } from '@/components/SessionJoin';
import { Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { CalendarPlus, GraduationCap, Star } from 'lucide-react-native';
import { Badge, Body, Button, Card, Empty, ErrorText, IconChip, Loading, Notice, Row, Screen, Sub } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { C } from '@/lib/theme';
import type { SessionStatus, TutorSession } from '@/lib/types';

const statusMeta: Record<SessionStatus, { label: string; tone: 'gray' | 'honey' | 'green' | 'red' | 'blue'; accent: string }> = {
  unpaid: { label: 'Payment needed', tone: 'honey', accent: C.honey },
  pending: { label: 'Waiting for confirmation', tone: 'blue', accent: C.blue },
  confirmed: { label: 'Confirmed', tone: 'green', accent: C.green },
  rejected: { label: 'Payment rejected', tone: 'red', accent: C.red },
  completed: { label: 'Completed', tone: 'gray', accent: '#C9C7DA' },
  cancelled: { label: 'Cancelled', tone: 'gray', accent: '#C9C7DA' },
};

function Stars({ value, onPick }: { value: number | null; onPick?: (n: number) => void }) {
  return (
    <Row gap={4}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable key={n} disabled={!onPick} onPress={() => onPick?.(n)} hitSlop={6}>
          <Star size={26} color={C.honey} fill={(value ?? 0) >= n ? C.honey : 'transparent'} />
        </Pressable>
      ))}
    </Row>
  );
}

export default function Tutor() {
  const [items, setItems] = useState<TutorSession[] | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await api.mySessions());
      setError('');
    } catch (e) {
      setError(errMsg(e));
      setItems((v) => v ?? []);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  async function act(id: number, fn: () => Promise<unknown>) {
    setBusyId(id);
    setError('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusyId(null);
    }
  }

  if (!items) return <Loading />;

  return (
    <Screen
      refreshing={refreshing}
      onRefresh={async () => {
        setRefreshing(true);
        await load();
        setRefreshing(false);
      }}
    >
      <Card accent={C.primary}>
        <Row>
          <IconChip icon={GraduationCap} />
          <View style={{ flex: 1 }}>
            <Body bold>1-to-1 tutoring</Body>
            <Sub>Book a live video session to clear a concept or a doubt. Paid, pick a length and time.</Sub>
          </View>
        </Row>
        <Button label="Book a session" icon={CalendarPlus} onPress={() => router.push('/book')} />
      </Card>

      <ErrorText>{error}</ErrorText>

      {items.length === 0 ? <Empty icon={GraduationCap} title="No sessions yet" text="Your bookings will show up here." /> : null}

      {items.map((s) => {
        const m = statusMeta[s.status];
        const busy = busyId === s.id;
        return (
          <Card key={s.id} accent={m.accent}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Badge label={m.label} tone={m.tone} />
              <Sub>{s.durationMin} min</Sub>
            </Row>
            <Body size={17} bold>{s.topic}</Body>
            <Sub size={14}>{fmtDateTime(s.startAt)}</Sub>

            {s.status === 'unpaid' ? (
              <Row>
                <View style={{ flex: 1 }}>
                  <Button small label="Pay now" onPress={() => router.push({ pathname: '/checkout', params: { sessionId: String(s.id) } })} />
                </View>
                <Button small variant="danger" label="Cancel" loading={busy} onPress={() => act(s.id, () => api.cancelSession(s.id))} />
              </Row>
            ) : null}

            {s.status === 'pending' ? <Notice>Your payment is being checked. You will see the meeting link here once confirmed.</Notice> : null}

            {s.status === 'confirmed' ? <SessionJoin s={s} onOpen={load} /> : null}

            {s.status === 'rejected' ? <Notice tone="red">We could not match your payment. Open the booking and pay again with the correct transaction ID.</Notice> : null}

            {s.status === 'completed' ? (
              s.rating ? (
                <Row><Stars value={s.rating} /><Sub>Thanks for rating</Sub></Row>
              ) : (
                <View style={{ gap: 6 }}>
                  <Sub size={14}>How was your session?</Sub>
                  <Stars value={null} onPick={(n) => act(s.id, () => api.rateSession(s.id, n, ''))} />
                </View>
              )
            ) : null}
          </Card>
        );
      })}
    </Screen>
  );
}
