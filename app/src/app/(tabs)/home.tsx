import React, { useCallback, useState } from 'react';
import { SessionJoin } from '@/components/SessionJoin';
import { Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Award, CalendarClock, Flame, Target, Trophy } from 'lucide-react-native';
import { Badge, Body, Button, Card, ErrorText, H2, IconChip, Loading, Row, Screen, Sub } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { countdown, fmtDate, fmtDateTime } from '@/lib/format';
import { syncReminders } from '@/lib/notifications';
import { C, radius } from '@/lib/theme';
import type { HomeSummary } from '@/lib/types';

function Stat({ label, value, icon: Icon }: { label: string; value: string; icon: typeof Trophy }) {
  return (
    <View style={{ flex: 1, minWidth: 140, backgroundColor: C.card, borderRadius: radius.md, padding: 14, gap: 4, borderWidth: 1, borderColor: C.line }}>
      <Icon size={18} color={C.primary} />
      <Text style={{ fontSize: 24, fontWeight: '800', color: C.ink }}>{value}</Text>
      <Sub>{label}</Sub>
    </View>
  );
}

export default function Home() {
  const { user } = useAuth();
  const [d, setD] = useState<HomeSummary | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const h = await api.home();
      setD(h);
      void syncReminders(h.active, h.nextSession ? [h.nextSession] : []);
      setError('');
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  if (!d) return error ? <Screen><ErrorText>{error}</ErrorText></Screen> : <Loading />;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const open = (id: number) => router.push({ pathname: '/contest/[id]', params: { id: String(id) } });

  return (
    <Screen
      refreshing={refreshing}
      onRefresh={async () => {
        setRefreshing(true);
        await load();
        setRefreshing(false);
      }}
    >
      <View>
        <Text style={{ fontSize: 26, fontWeight: '800', color: C.ink }}>{greet}, {(d.name || user?.name || '').split(' ')[0]}</Text>
        <Sub size={14}>Here is how you are doing.</Sub>
      </View>
      <ErrorText>{error}</ErrorText>

      <Row style={{ flexWrap: 'wrap' }} gap={10}>
        <Stat icon={Trophy} label="Contests played" value={String(d.stats.played)} />
        <Stat icon={Flame} label="Best rank" value={d.stats.bestRank ? `#${d.stats.bestRank}` : '-'} />
        <Stat icon={Target} label="Average score" value={d.stats.played ? `${d.stats.avgPercent}%` : '-'} />
        <Stat icon={Award} label="Certificates" value={String(d.stats.completed)} />
      </Row>

      {d.nextSession ? (
        <Card accent={C.green}>
          <Row gap={10}>
            <IconChip icon={CalendarClock} color={C.green} bg={C.greenSoft} />
            <View style={{ flex: 1 }}>
              <Body bold>Next tutoring session</Body>
              <Sub>{d.nextSession.topic} · {fmtDateTime(d.nextSession.startAt)}</Sub>
            </View>
            <Badge label={d.nextSession.status === 'confirmed' ? 'Confirmed' : d.nextSession.status === 'pending' ? 'Checking payment' : 'Payment needed'} tone={d.nextSession.status === 'confirmed' ? 'green' : d.nextSession.status === 'pending' ? 'blue' : 'honey'} />
          </Row>
          {d.nextSession.status === 'confirmed' ? (
            <SessionJoin s={d.nextSession} onOpen={() => void load()} />
          ) : (
            <Button small variant="secondary" label="Open my sessions" onPress={() => router.push('/tutor')} />
          )}
        </Card>
      ) : null}

      <H2>Live and upcoming</H2>
      {d.active.length === 0 ? <Sub size={14}>No contests scheduled right now. Check Contests for past results.</Sub> : null}
      {d.active.map((c) => (
        <Card key={c.id} accent={c.phase === 'live' ? C.red : c.phase === 'lobby' ? C.honey : C.blue} onPress={() => open(c.id)}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Badge label={c.phase === 'live' ? 'Live now' : c.phase === 'lobby' ? 'Lobby open' : 'Upcoming'} tone={c.phase === 'live' ? 'red' : c.phase === 'lobby' ? 'honey' : 'blue'} />
            <Badge label={c.joined ? 'You joined' : 'Free'} tone={c.joined ? 'primary' : 'green'} />
          </Row>
          <Body size={17} bold>{c.title}</Body>
          <Sub>{c.phase === 'live' ? 'Happening now' : c.phase === 'lobby' ? 'Lobby is open. Join now' : `Starts ${fmtDateTime(c.startAt)} · in ${countdown(c.startAt - Date.now())}`} · {c.questionCount} questions</Sub>
        </Card>
      ))}

      {d.recent.length > 0 ? (
        <>
          <Row style={{ justifyContent: 'space-between' }}>
            <H2>Your recent results</H2>
            <Button small variant="ghost" label="All past contests" onPress={() => router.push('/contests')} />
          </Row>
          {d.recent.map((r) => (
            <Card key={r.contestId} onPress={() => open(r.contestId)}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Body size={16} bold>{r.title}</Body>
                <Badge label={`#${r.rank} of ${r.participants}`} tone={r.rank <= 3 ? 'honey' : 'gray'} />
              </Row>
              <Sub>{r.percent}% correct · {r.score} pts · {fmtDate(r.endedAt)}</Sub>
              {r.completed ? (
                <Button small variant="secondary" icon={Award} label="Certificates" onPress={() => router.push({ pathname: '/certificate/[id]', params: { id: String(r.contestId) } })} />
              ) : null}
            </Card>
          ))}
        </>
      ) : null}
    </Screen>
  );
}
