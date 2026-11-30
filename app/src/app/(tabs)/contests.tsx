import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Award, Clock, Radio, Trophy, Users } from 'lucide-react-native';
import { Badge, Body, Card, Chip, Empty, ErrorText, IconChip, Loading, Row, Screen, Sub } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { C } from '@/lib/theme';
import type { ContestSummary, Phase } from '@/lib/types';

type Tab = 'open' | 'past' | 'mine';
const phaseTone = { live: 'red', lobby: 'honey', upcoming: 'blue', finished: 'gray' } as const;
const phaseLabel: Record<Phase, string> = { live: 'Live now', lobby: 'Lobby open', upcoming: 'Upcoming', finished: 'Finished' };
const phaseOrder: Record<Phase, number> = { live: 0, lobby: 1, upcoming: 2, finished: 3 };

export default function Contests() {
  const [tab, setTab] = useState<Tab>('open');
  const [all, setAll] = useState<ContestSummary[] | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const rows = await api.contests();
      setAll(rows.sort((a, b) => phaseOrder[a.phase] - phaseOrder[b.phase] || (a.phase === 'finished' ? b.startAt - a.startAt : a.startAt - b.startAt)));
      setError('');
    } catch (e) {
      setError(errMsg(e));
      setAll((v) => v ?? []);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  if (!all) return <Loading />;
  const items = all.filter((c) => (tab === 'open' ? c.phase !== 'finished' : tab === 'past' ? c.phase === 'finished' : c.joined));

  return (
    <Screen
      refreshing={refreshing}
      onRefresh={async () => {
        setRefreshing(true);
        await load();
        setRefreshing(false);
      }}
    >
      <Card accent={C.honey}>
        <Row>
          <IconChip icon={Trophy} color="#A86500" bg={C.honeySoft} />
          <View style={{ flex: 1 }}>
            <Body bold>Every contest is free</Body>
            <Sub>Join, play live, climb the leaderboard and earn certificates. No entry fee.</Sub>
          </View>
        </Row>
      </Card>

      <Row>
        <Chip label="Live & upcoming" active={tab === 'open'} onPress={() => setTab('open')} />
        <Chip label="Past results" active={tab === 'past'} onPress={() => setTab('past')} />
        <Chip label="My contests" active={tab === 'mine'} onPress={() => setTab('mine')} />
      </Row>

      <ErrorText>{error}</ErrorText>

      {items.length === 0 && !error ? (
        <Empty icon={Trophy} title={tab === 'mine' ? 'You have not joined any contest' : tab === 'past' ? 'No past contests yet' : 'No contests right now'} text={tab === 'mine' ? 'Join one from Live & upcoming.' : tab === 'past' ? 'Finished contests and their leaderboards will appear here.' : 'Check back soon.'} />
      ) : null}

      {items.map((c) => (
        <Card key={c.id} accent={c.phase === 'live' ? C.red : c.phase === 'lobby' ? C.honey : c.phase === 'upcoming' ? C.blue : '#C9C7DA'} onPress={() => router.push({ pathname: '/contest/[id]', params: { id: String(c.id) } })}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Badge label={phaseLabel[c.phase]} tone={phaseTone[c.phase]} />
            <Badge label="Free" tone="green" />
          </Row>
          <Body size={18} bold>{c.title}</Body>
          {c.description ? <Sub size={14}>{c.description}</Sub> : null}
          <Row gap={14} style={{ flexWrap: 'wrap' }}>
            <Row gap={5}><Clock size={14} color={C.sub} /><Sub>{fmtDateTime(c.startAt)}</Sub></Row>
            <Row gap={5}><Radio size={14} color={C.sub} /><Sub>{c.questionCount} questions</Sub></Row>
            <Row gap={5}><Users size={14} color={C.sub} /><Sub>{c.players} joined</Sub></Row>
          </Row>
          {c.joined ? (
            <Row gap={8} style={{ flexWrap: 'wrap' }}>
              <Badge label="You joined" tone="primary" />
              {c.myRank ? <Badge label={`Rank #${c.myRank} · ${c.myScore} pts · ${c.myPercent}%`} tone="honey" /> : null}
              {c.completed ? <Row gap={4}><Award size={14} color={C.primary} /><Sub>Certificates ready</Sub></Row> : null}
            </Row>
          ) : null}
          {c.phase === 'finished' ? <Sub size={13}>Tap to see the full leaderboard{c.joined ? ' and review your answers' : ''}.</Sub> : null}
        </Card>
      ))}
    </Screen>
  );
}
