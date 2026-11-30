import React, { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Linking } from 'react-native';
import { CalendarClock } from 'lucide-react-native';
import { Badge, Body, Button, Card, Empty, ErrorText, Field, Loading, Row, Screen, Sub } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { C } from '@/lib/theme';
import type { AdminSession } from '@/lib/types';

const tone = { unpaid: 'honey', pending: 'blue', confirmed: 'green', rejected: 'red', completed: 'gray', cancelled: 'gray' } as const;

function SessionCard({ s, onChanged, onError }: { s: AdminSession; onChanged: () => void; onError: (m: string) => void }) {
  const [link, setLink] = useState(s.meetingLink);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      onChanged();
    } catch (e) {
      onError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card accent={s.status === 'confirmed' ? C.green : s.status === 'pending' ? C.blue : '#C9C7DA'}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Badge label={s.status} tone={tone[s.status]} />
        <Sub>{s.durationMin} min</Sub>
      </Row>
      <Body bold>{s.topic}</Body>
      <Sub size={14}>{s.userName} · {s.userEmail}</Sub>
      <Body size={14}>{fmtDateTime(s.startAt)}</Body>
      {s.notes ? <Sub size={14}>{s.notes}</Sub> : null}
      {s.rating ? <Sub>Rated {s.rating}/5{s.review ? ` · ${s.review}` : ''}</Sub> : null}

      {s.status === 'confirmed' ? (
        <>
          <Sub size={13}>Players only get this link 10 minutes before the start. Leave it empty to use the default link from settings.</Sub>
          <Button small variant="secondary" label="Create a Google Meet link" onPress={() => void Linking.openURL('https://meet.google.com/new')} />
          <Field label="Meeting link" value={link} onChangeText={setLink} placeholder="https://meet.google.com/..." autoCapitalize="none" />
          <Row>
            <Button small label="Save link" loading={busy} onPress={() => run(() => api.adminSetLink(s.id, link))} />
            <Button small variant="success" label="Mark completed" disabled={busy} onPress={() => run(() => api.adminSetStatus(s.id, 'completed'))} />
          </Row>
          <Button small variant="danger" label="Cancel session" disabled={busy} onPress={() => run(() => api.adminSetStatus(s.id, 'cancelled'))} />
        </>
      ) : null}
    </Card>
  );
}

export default function AdminSessions() {
  const [items, setItems] = useState<AdminSession[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setItems(await api.adminSessions());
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

  if (!items) return <Loading />;
  const visible = items.filter((s) => s.status !== 'unpaid' || s.holdUntil > Date.now());
  const rank = (s: AdminSession) => (s.status === 'confirmed' ? 0 : s.status === 'pending' ? 1 : 2);
  const sorted = [...visible].sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? b.startAt - a.startAt : a.startAt - b.startAt));

  return (
    <Screen>
      <ErrorText>{error}</ErrorText>
      {sorted.length === 0 ? <Empty icon={CalendarClock} title="No bookings yet" /> : null}
      {sorted.map((s) => (
        <SessionCard key={`${s.id}-${s.status}-${s.meetingLink}`} s={s} onChanged={load} onError={setError} />
      ))}
    </Screen>
  );
}
