import React, { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Banknote } from 'lucide-react-native';
import { Badge, Body, Button, Card, Chip, Empty, ErrorText, Loading, Row, Screen, Sub } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { fmtDateTime, pkr, usd } from '@/lib/format';
import { C } from '@/lib/theme';
import type { AdminOrder } from '@/lib/types';

const tone = { awaiting: 'gray', pending: 'blue', paid: 'green', rejected: 'red' } as const;
type Filter = 'pending' | 'all';

export default function AdminOrders() {
  const [filter, setFilter] = useState<Filter>('pending');
  const [items, setItems] = useState<AdminOrder[] | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async (f: Filter) => {
    try {
      setItems(await api.adminOrders(f === 'pending' ? 'pending' : undefined));
      setError('');
    } catch (e) {
      setError(errMsg(e));
      setItems((v) => v ?? []);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(filter);
    }, [load, filter])
  );

  async function decide(o: AdminOrder, action: 'approve' | 'reject') {
    setBusyId(o.id);
    setError('');
    try {
      if (action === 'approve') await api.adminApprove(o.id);
      else await api.adminReject(o.id);
      await load(filter);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusyId(null);
    }
  }

  if (!items) return <Loading />;

  return (
    <Screen>
      <Row>
        <Chip label="Needs review" active={filter === 'pending'} onPress={() => { setItems(null); setFilter('pending'); }} />
        <Chip label="All payments" active={filter === 'all'} onPress={() => { setItems(null); setFilter('all'); }} />
      </Row>
      <ErrorText>{error}</ErrorText>
      {items.length === 0 ? <Empty icon={Banknote} title="Nothing to review" text="New manual payments appear here." /> : null}
      {items.map((o) => (
        <Card key={o.id} accent={o.status === 'pending' ? C.blue : o.status === 'paid' ? C.green : '#C9C7DA'}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Badge label={o.status} tone={tone[o.status]} />
            <Sub>{o.method === 'card' ? 'Card' : 'Manual'}</Sub>
          </Row>
          <Body bold>{o.userName} · Session #{o.sessionId}</Body>
          <Sub size={14}>{o.userEmail}</Sub>
          <Body>{o.method === 'card' ? usd(o.amountUsd) : pkr(o.amountPkr)}</Body>
          {o.payerReference ? <Body size={14}>Transaction ID: <Body size={14} bold>{o.payerReference}</Body></Body> : null}
          <Sub>{fmtDateTime(o.createdAt)}</Sub>
          {o.status === 'pending' ? (
            <Row>
              <Button small variant="success" label="Approve" loading={busyId === o.id} onPress={() => decide(o, 'approve')} />
              <Button small variant="danger" label="Reject" disabled={busyId === o.id} onPress={() => decide(o, 'reject')} />
            </Row>
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}
