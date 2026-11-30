import React, { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Send } from 'lucide-react-native';
import { Body, Button, Card, Chip, ErrorText, Field, H2, Notice, Row, Screen, Sub } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import type { AdminContestRow, Broadcast } from '@/lib/types';

const audiences = [
  { id: 'all', label: 'Everyone' },
  { id: 'contest', label: 'A contest' },
  { id: 'admins', label: 'Admins (test)' },
] as const;

export default function AdminNotify() {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState<'all' | 'contest' | 'admins'>('all');
  const [contests, setContests] = useState<AdminContestRow[]>([]);
  const [contestId, setContestId] = useState<number | null>(null);
  const [history, setHistory] = useState<Broadcast[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const load = useCallback(() => {
    api.adminBroadcasts().then(setHistory).catch((e) => setError(errMsg(e)));
    api.adminContests().then(setContests).catch(() => undefined);
  }, []);
  useFocusEffect(useCallback(() => load(), [load]));

  async function send() {
    setBusy(true);
    setError('');
    setDone('');
    try {
      const r = await api.adminSendBroadcast(title, body, audience, audience === 'contest' ? contestId : null);
      setDone(r.devices === 0 ? 'Saved, but no phones are registered for this audience yet.' : `Queued for ${r.devices} phone${r.devices === 1 ? '' : 's'}. Delivery takes up to a minute.`);
      setTitle('');
      setBody('');
      load();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const ready = title.trim().length > 0 && body.trim().length > 0 && (audience !== 'contest' || contestId !== null);
  return (
    <Screen>
      <Card>
        <H2>Send a notification</H2>
        <Field label={`Title (${title.length}/60)`} value={title} onChangeText={setTitle} maxLength={60} />
        <Field label={`Message (${body.length}/178)`} value={body} onChangeText={setBody} maxLength={178} multiline />
        <Sub size={13}>Send to</Sub>
        <Row style={{ flexWrap: 'wrap' }}>
          {audiences.map((a) => (
            <Chip key={a.id} label={a.label} active={audience === a.id} onPress={() => setAudience(a.id)} />
          ))}
        </Row>
        {audience === 'contest' ? (
          <Row style={{ flexWrap: 'wrap' }}>
            {contests.slice(0, 12).map((c) => (
              <Chip key={c.id} label={c.title} active={contestId === c.id} onPress={() => setContestId(c.id)} />
            ))}
          </Row>
        ) : null}
        <Notice>Only people who turned on News notifications and have a registered phone receive it.</Notice>
        <ErrorText>{error}</ErrorText>
        {done ? <Notice tone="green">{done}</Notice> : null}
        <Button icon={Send} label="Send now" onPress={send} loading={busy} disabled={!ready} />
      </Card>
      <H2>Sent</H2>
      {history.length === 0 ? <Sub size={14}>Nothing sent yet.</Sub> : null}
      {history.map((b) => (
        <Card key={b.id}>
          <Body bold>{b.title}</Body>
          <Body size={14}>{b.body}</Body>
          <Sub>{fmtDateTime(b.createdAt)} · {b.audience} · {b.devices} phones</Sub>
        </Card>
      ))}
    </Screen>
  );
}
