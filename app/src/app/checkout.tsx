import React, { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { CheckCircle2, CreditCard, Landmark } from 'lucide-react-native';
import { Body, Button, Card, Chip, ErrorText, Field, H2, Loading, Notice, Row, Screen, Sub } from '@/components/ui';
import { api, errMsg, startCardCheckout } from '@/lib/api';
import { fmtDateTime, pkr, usd } from '@/lib/format';
import { C } from '@/lib/theme';
import type { AppConfig, SessionType, TutorSession } from '@/lib/types';

// Pays for one tutoring booking. (AI chat plans will reuse this screen when that feature is switched on:
// see src/disabled/README.md.)
export default function Checkout() {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const [session, setSession] = useState<TutorSession | null>(null);
  const [type, setType] = useState<SessionType | null>(null);
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [method, setMethod] = useState<'manual' | 'card'>('manual');
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<'manual' | 'card' | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [c, mine] = await Promise.all([api.config(), api.mySessions()]);
        const s = mine.find((x) => String(x.id) === sessionId);
        const t = c.sessionTypes.find((x) => x.minutes === s?.durationMin);
        if (!s || !t) throw new Error('Booking not found');
        if (s.status !== 'unpaid') throw new Error('This booking is not waiting for payment');
        setCfg(c);
        setSession(s);
        setType(t);
      } catch (e) {
        setError(errMsg(e));
      }
    })();
  }, [sessionId]);

  async function pay() {
    if (!session) return;
    setError('');
    setBusy(true);
    try {
      if (method === 'manual') {
        await api.payManual(session.id, ref);
      } else {
        const r = await startCardCheckout(session.id);
        await Linking.openURL(r.checkoutUrl);
      }
      setDone(method);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  if (!session || !type || !cfg) return error ? <Screen><ErrorText>{error}</ErrorText></Screen> : <Loading />;

  const cardOk = cfg.cardEnabled && type.cardReady;

  if (done) {
    return (
      <Screen>
        <Card accent={C.green}>
          <CheckCircle2 size={36} color={C.green} />
          <H2>{done === 'manual' ? 'Payment submitted' : 'Finish payment in your browser'}</H2>
          <Body color={C.sub}>
            {done === 'manual'
              ? 'We will check your transaction ID and confirm shortly, usually within a few hours. You will see the update in the app.'
              : 'After you pay, your session is confirmed automatically. Come back here and pull to refresh.'}
          </Body>
          <Button label="Done" onPress={() => router.dismissTo('/tutor')} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <Card accent={C.primary}>
        <H2>{session.durationMin} min tutoring session</H2>
        <Sub size={14}>{session.topic} · {fmtDateTime(session.startAt)}</Sub>
        <Row gap={10}>
          <Body size={24} bold>{pkr(type.pricePkr)}</Body>
          {cardOk ? <Sub>or {usd(type.priceUsd)} by card</Sub> : null}
        </Row>
      </Card>

      <Row>
        <Chip label="Pay in PKR" active={method === 'manual'} onPress={() => setMethod('manual')} />
        {cardOk ? <Chip label="Card (USD)" active={method === 'card'} onPress={() => setMethod('card')} /> : null}
      </Row>

      {method === 'manual' ? (
        <Card>
          <Row><Landmark size={18} color={C.primary} /><H2>Send {pkr(type.pricePkr)}</H2></Row>
          <Notice>{cfg.instructions}</Notice>
          <Field label="Transaction ID" value={ref} onChangeText={setRef} placeholder="From your payment receipt" autoCapitalize="characters" />
        </Card>
      ) : (
        <Card>
          <Row><CreditCard size={18} color={C.primary} /><H2>Pay {usd(type.priceUsd)} by card</H2></Row>
          <Sub size={14}>You will go to a secure checkout page. Works for cards from any country.</Sub>
        </Card>
      )}

      <ErrorText>{error}</ErrorText>
      <Button label={method === 'manual' ? 'I have paid' : 'Continue to card checkout'} onPress={pay} loading={busy} />
    </Screen>
  );
}
