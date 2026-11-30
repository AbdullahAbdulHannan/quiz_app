import React, { useCallback, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { Plus, Trophy } from 'lucide-react-native';
import { Badge, Body, Button, Card, Empty, ErrorText, Loading, Row, Screen, Sub } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { C } from '@/lib/theme';
import type { AdminContestRow } from '@/lib/types';

export default function AdminContests() {
  const [items, setItems] = useState<AdminContestRow[] | null>(null);
  const [error, setError] = useState('');

  useFocusEffect(
    useCallback(() => {
      api.adminContests()
        .then(setItems)
        .catch((e) => {
          setError(errMsg(e));
          setItems([]);
        });
    }, [])
  );

  if (!items) return <Loading />;
  return (
    <Screen>
      <Button label="New contest" icon={Plus} onPress={() => router.push('/admin/contest-edit')} />
      <ErrorText>{error}</ErrorText>
      {items.length === 0 ? <Empty icon={Trophy} title="No contests yet" text="Create the first one. Contests are free for everyone." /> : null}
      {items.map((c) => (
        <Card key={c.id} accent={c.status === 'draft' ? '#C9C7DA' : C.primary} onPress={() => router.push({ pathname: '/admin/contest-edit', params: { id: String(c.id) } })}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Badge label={c.status === 'draft' ? 'Draft' : 'Published'} tone={c.status === 'draft' ? 'gray' : 'green'} />
            <Sub>{c.category}</Sub>
          </Row>
          <Body size={17} bold>{c.title}</Body>
          <Sub size={14}>{fmtDateTime(c.startAt)} · {c.questionCount} questions · {c.perQuestionSeconds}s each · {c.players} joined</Sub>
        </Card>
      ))}
    </Screen>
  );
}
