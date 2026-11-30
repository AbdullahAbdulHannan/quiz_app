import React, { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { Body, Button, Card, Chip, ErrorText, Field, H2, Loading, Notice, Row, Screen, Sub } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { dayKey, fmtDay, fmtTime, pkr, usd } from '@/lib/format';
import { C } from '@/lib/theme';
import type { SessionType } from '@/lib/types';

export default function Book() {
  const [types, setTypes] = useState<SessionType[] | null>(null);
  const [minutes, setMinutes] = useState(30);
  const [slots, setSlots] = useState<number[] | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<number | null>(null);
  const [topic, setTopic] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.config()
      .then((c) => {
        setTypes(c.sessionTypes);
        setMinutes(c.sessionTypes[0]?.minutes ?? 30);
      })
      .catch((e) => setError(errMsg(e)));
  }, []);

  useEffect(() => {
    setSlots(null);
    setSlot(null);
    api.slots(minutes, 10)
      .then((s) => {
        setSlots(s);
        setDay(s.length ? dayKey(s[0]) : null);
      })
      .catch((e) => {
        setError(errMsg(e));
        setSlots([]);
      });
  }, [minutes]);

  const days = useMemo(() => {
    const m = new Map<string, number>();
    (slots ?? []).forEach((s) => {
      const k = dayKey(s);
      if (!m.has(k)) m.set(k, s);
    });
    return [...m.entries()];
  }, [slots]);

  const type = types?.find((t) => t.minutes === minutes);

  async function submit() {
    setError('');
    if (topic.trim().length < 3) return setError('Tell the tutor what you need help with');
    if (slot === null) return setError('Pick a time');
    setBusy(true);
    try {
      const s = await api.book(topic, notes, minutes, slot);
      router.replace({ pathname: '/checkout', params: { sessionId: String(s.id) } });
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
      // slot may have been taken: refresh the list
      api.slots(minutes, 10).then(setSlots).catch(() => {});
    }
  }

  if (!types) return error ? <Screen><ErrorText>{error}</ErrorText></Screen> : <Loading />;

  return (
    <Screen>
      <Card>
        <H2>Session length</H2>
        <Row style={{ flexWrap: 'wrap' }}>
          {types.map((t) => (
            <Chip key={t.minutes} label={`${t.minutes} min`} active={minutes === t.minutes} onPress={() => setMinutes(t.minutes)} />
          ))}
        </Row>
        {type ? <Sub size={14}>{pkr(type.pricePkr)}{type.cardReady ? ` or ${usd(type.priceUsd)} by card` : ''}</Sub> : null}
      </Card>

      <Card>
        <H2>Pick a time</H2>
        {slots === null ? <Loading /> : null}
        {slots && slots.length === 0 ? <Notice tone="honey">No free times in the next 10 days for this length.</Notice> : null}
        {days.length > 0 ? (
          <>
            <Row style={{ flexWrap: 'wrap' }}>
              {days.map(([k, first]) => (
                <Chip key={k} label={fmtDay(first)} active={day === k} onPress={() => { setDay(k); setSlot(null); }} />
              ))}
            </Row>
            <Row style={{ flexWrap: 'wrap' }}>
              {(slots ?? []).filter((s) => dayKey(s) === day).map((s) => (
                <Chip key={s} label={fmtTime(s)} active={slot === s} onPress={() => setSlot(s)} />
              ))}
            </Row>
            <Sub>Times are shown in your device time zone.</Sub>
          </>
        ) : null}
      </Card>

      <Card>
        <H2>What do you need help with?</H2>
        <Field label="Topic" value={topic} onChangeText={setTopic} placeholder="e.g. Limits and continuity" maxLength={200} />
        <Field label="Details (optional)" value={notes} onChangeText={setNotes} placeholder="Where are you stuck? Paste a question if you like." multiline maxLength={2000} />
      </Card>

      <ErrorText>{error}</ErrorText>
      <Button label="Continue to payment" onPress={submit} loading={busy} disabled={slot === null} />
      <View style={{ alignItems: 'center' }}>
        <Text style={{ color: C.sub, fontSize: 12, textAlign: 'center' }}>Your slot is held for 30 minutes while you pay.</Text>
      </View>
      <Body color="transparent">.</Body>
    </Screen>
  );
}
