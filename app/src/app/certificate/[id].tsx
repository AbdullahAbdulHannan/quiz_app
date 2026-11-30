import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Copy, Download, Share2 } from 'lucide-react-native';
import { Body, Button, Card, Chip, ErrorText, Loading, Notice, Row, Screen, Sub } from '@/components/ui';
import { CertificateCard, CERT_W, ordinal, type CertKind } from '@/components/CertificateCard';
import { api, errMsg } from '@/lib/api';
import { downloadCertificate, renderCertificate, shareCertificate } from '@/lib/certShare';
import { APP_NAME, certificateCaption } from '@/lib/brand';
import type { Certificate } from '@/lib/types';

export default function CertificateScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [cert, setCert] = useState<Certificate | null>(null);
  const [kind, setKind] = useState<CertKind>('position');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [busy, setBusy] = useState<'' | 'share' | 'save'>('');
  const ref = useRef<any>(null);

  useEffect(() => {
    api.certificate(Number(id)).then(setCert).catch((e) => setError(errMsg(e)));
  }, [id]);

  useEffect(() => {
    api.config().then((c) => setShareUrl(c.shareUrl || '')).catch(() => undefined);
  }, []);

  if (!cert) {
    return error ? (
      <Screen>
        <Stack.Screen options={{ title: 'Certificate' }} />
        <ErrorText>{error}</ErrorText>
      </Screen>
    ) : (
      <Loading />
    );
  }

  const filename = `${APP_NAME.toLowerCase()}-${kind}-${cert.contestId}.png`;
  const caption = certificateCaption({ contestTitle: cert.contestTitle, rank: cert.rank, participants: cert.participants, percent: cert.percent, completed: kind === 'participation' }, shareUrl);

  async function run(what: 'share' | 'save') {
    setError('');
    setNote('');
    setBusy(what);
    try {
      const uri = await renderCertificate(ref);
      if (what === 'share') {
        const r = await shareCertificate(uri, caption, filename);
        setNote(r === 'downloaded' ? 'Sharing files is not supported in this browser, so the image was saved. Post it from your gallery and paste the caption.' : 'Caption copied. Paste it into your post.');
      } else {
        await downloadCertificate(uri, filename);
        setNote('Saved to your photos.');
      }
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy('');
    }
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Your certificate' }} />
      <Row>
        <Chip label="Position" active={kind === 'position'} onPress={() => setKind('position')} />
        <Chip label="Participation" active={kind === 'participation'} onPress={() => setKind('participation')} />
      </Row>
      <ScrollView horizontal contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }} showsHorizontalScrollIndicator={false}>
        <View style={{ width: CERT_W, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 12, elevation: 4 }}>
          <CertificateCard cert={cert} kind={kind} viewRef={ref} />
        </View>
      </ScrollView>
      <Sub size={13}>{kind === 'position' ? 'Shows your rank and score.' : 'Shows that you completed the contest.'} Certificate no. {cert.certNo}</Sub>
      <Card>
        <Sub size={12}>CAPTION FOR YOUR POST</Sub>
        <Body size={14}>{caption}</Body>
        <Button small variant="secondary" icon={Copy} label="Copy caption" onPress={async () => { await Clipboard.setStringAsync(caption); setNote('Caption copied. Paste it into your post.'); }} />
      </Card>
      <Button label="Share" icon={Share2} onPress={() => run('share')} loading={busy === 'share'} />
      <Button label="Download image" icon={Download} variant="secondary" onPress={() => run('save')} loading={busy === 'save'} />
      {note ? <Notice tone="green">{note}</Notice> : null}
      <ErrorText>{error}</ErrorText>
      <Body color="transparent">.</Body>
    </Screen>
  );
}
