import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Banknote, Bell, CalendarClock, ChevronRight, Trophy } from 'lucide-react-native';
import { Body, Card, ErrorText, IconChip, Loading, Row, Screen, Sub } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { pkr, usd } from '@/lib/format';
import { C } from '@/lib/theme';
import type { AdminStats } from '@/lib/types';

function Stat({ label, value, tint }: { label: string; value: string | number; tint?: string }) {
  return (
    <View style={{ flexBasis: '47%', flexGrow: 1 }}>
      <Card accent={tint ?? C.primary}>
        <Sub>{label}</Sub>
        <Body size={24} bold>{value}</Body>
      </Card>
    </View>
  );
}

export default function AdminHome() {
  const [s, setS] = useState<AdminStats | null>(null);
  const [error, setError] = useState('');

  useFocusEffect(
    useCallback(() => {
      api.adminStats().then(setS).catch((e) => setError(errMsg(e)));
    }, [])
  );

  if (!s) return error ? <Screen><ErrorText>{error}</ErrorText></Screen> : <Loading />;

  const links = [
    { label: 'Contests', sub: 'Create and edit free contests', icon: Trophy, href: '/admin/contests' as const, badge: 0 },
    { label: 'Payments', sub: 'Approve manual PKR payments', icon: Banknote, href: '/admin/orders' as const, badge: s.pendingPayments },
    { label: 'Tutoring sessions', sub: 'Add meeting links, mark completed', icon: CalendarClock, href: '/admin/sessions' as const, badge: s.upcomingSessions },
    { label: 'Notifications', sub: 'Send a message to all players', icon: Bell, href: '/admin/notify' as const, badge: 0 },
  ];

  return (
    <Screen>
      <Row style={{ flexWrap: 'wrap', alignItems: 'stretch' }}>
        <Stat label="Users" value={s.users} />
        <Stat label="Contests" value={s.contests} tint={C.honey} />
        <Stat label="Contest entries" value={s.participations} tint={C.blue} />
        <Stat label="Upcoming sessions" value={s.upcomingSessions} tint={C.blue} />
        <Stat label="Revenue (manual)" value={pkr(s.revenuePkr)} tint={C.green} />
        <Stat label="Revenue (card)" value={usd(s.revenueUsd)} tint={C.green} />
      </Row>

      {links.map((l) => (
        <Card key={l.label} onPress={() => router.push(l.href)}>
          <Row>
            <IconChip icon={l.icon} />
            <View style={{ flex: 1 }}>
              <Body bold>{l.label}</Body>
              <Sub>{l.sub}</Sub>
            </View>
            {l.badge > 0 ? (
              <View style={{ backgroundColor: C.red, minWidth: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}>
                <Body size={12} bold color="#fff">{l.badge}</Body>
              </View>
            ) : null}
            <ChevronRight size={18} color={C.sub} />
          </Row>
        </Card>
      ))}
    </Screen>
  );
}
