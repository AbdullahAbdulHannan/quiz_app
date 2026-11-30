import React from 'react';
import { Text, View } from 'react-native';
import { Hexagon } from 'lucide-react-native';
import type { Certificate } from '@/lib/types';
import { fmtDate } from '@/lib/format';
import { APP_NAME, TAGLINE } from '@/lib/brand';

export type CertKind = 'position' | 'participation';

export const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

const palettes = {
  gold: { bg: '#FFF8E6', edge: '#E0A526', ink: '#5A3D00', soft: '#F5D98A' },
  silver: { bg: '#F4F6FA', edge: '#9AA5B8', ink: '#2F3A4D', soft: '#D5DBE6' },
  bronze: { bg: '#FFF1E6', edge: '#C47A3D', ink: '#5C3012', soft: '#EBC29C' },
  violet: { bg: '#F2EEFF', edge: '#5B3DF5', ink: '#21176B', soft: '#CFC5FF' },
};

// Fixed 4:5 layout (360 x 450) so the saved image looks the same on every phone and fits social posts.
export const CERT_W = 360;
export const CERT_H = 450;

export function CertificateCard({ cert, kind, viewRef }: { cert: Certificate; kind: CertKind; viewRef?: React.Ref<any> }) {
  const p = kind === 'participation' ? palettes.violet : cert.rank === 1 ? palettes.gold : cert.rank === 2 ? palettes.silver : cert.rank === 3 ? palettes.bronze : palettes.violet;
  const title = kind === 'position' ? 'Certificate of Position' : 'Certificate of Participation';

  return (
    <View ref={viewRef} collapsable={false} style={{ width: CERT_W, height: CERT_H, backgroundColor: p.bg, padding: 10 }}>
      <View style={{ flex: 1, borderWidth: 3, borderColor: p.edge, padding: 4 }}>
        <View style={{ flex: 1, borderWidth: 1, borderColor: p.soft, alignItems: 'center', paddingHorizontal: 20, paddingTop: 18, paddingBottom: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Hexagon size={20} color={p.edge} fill={p.edge} />
            <Text style={{ fontSize: 16, fontWeight: '800', color: p.ink, letterSpacing: 0.5 }}>{APP_NAME}</Text>
          </View>
          <Text style={{ marginTop: 14, fontSize: 21, fontWeight: '800', color: p.ink, textAlign: 'center', letterSpacing: 0.3 }}>{title}</Text>
          <Text style={{ marginTop: 10, fontSize: 12, color: p.ink, opacity: 0.7 }}>This certificate is proudly presented to</Text>
          <Text numberOfLines={2} adjustsFontSizeToFit style={{ marginTop: 6, fontSize: 28, fontWeight: '800', color: p.ink, textAlign: 'center' }}>{cert.name}</Text>
          <View style={{ height: 2, width: 90, backgroundColor: p.edge, marginVertical: 10 }} />

          {kind === 'position' ? (
            <>
              <Text style={{ fontSize: 12, color: p.ink, opacity: 0.7, textAlign: 'center' }}>for securing</Text>
              <Text style={{ fontSize: 44, fontWeight: '900', color: p.edge, lineHeight: 50 }}>{ordinal(cert.rank)} place</Text>
              <Text style={{ fontSize: 12, color: p.ink, opacity: 0.7 }}>out of {cert.participants} participants · Top {cert.topPercent}%</Text>
            </>
          ) : (
            <>
              <Text style={{ fontSize: 12, color: p.ink, opacity: 0.7, textAlign: 'center' }}>for completing</Text>
            </>
          )}
          <Text numberOfLines={2} style={{ marginTop: 6, fontSize: 16, fontWeight: '700', color: p.ink, textAlign: 'center' }}>{cert.contestTitle}</Text>

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            <Stat label="Score" value={`${cert.percent}%`} p={p} />
            <Stat label="Correct" value={`${cert.correct}/${cert.total}`} p={p} />
            <Stat label="Points" value={String(cert.points)} p={p} />
          </View>

          <View style={{ flex: 1 }} />
          <Text style={{ fontSize: 11, color: p.ink, opacity: 0.75 }}>{fmtDate(cert.date)}</Text>
          <Text style={{ fontSize: 10, color: p.ink, opacity: 0.6, marginTop: 2 }}>Certificate no. {cert.certNo}</Text>
          <Text style={{ fontSize: 10, fontWeight: '700', color: p.edge, marginTop: 4 }}>{TAGLINE} · Join the next one on {APP_NAME}</Text>
        </View>
      </View>
    </View>
  );
}

function Stat({ label, value, p }: { label: string; value: string; p: (typeof palettes)['gold'] }) {
  return (
    <View style={{ minWidth: 80, alignItems: 'center', paddingVertical: 8, paddingHorizontal: 8, backgroundColor: '#ffffffaa', borderWidth: 1, borderColor: p.soft, borderRadius: 10 }}>
      <Text style={{ fontSize: 20, fontWeight: '800', color: p.ink }}>{value}</Text>
      <Text style={{ fontSize: 10, color: p.ink, opacity: 0.7 }}>{label}</Text>
    </View>
  );
}
