import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Award, Bell, LogOut, Shield, Trash2 } from 'lucide-react-native';
import { Badge, Body, Button, Card, Chip, Divider, ErrorText, Field, H2, Row, Screen, Sub } from '@/components/ui';
import { api, errMsg } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate } from '@/lib/format';
import { C } from '@/lib/theme';
import { pushStatusText, registerForPush } from '@/lib/notifications';
import type { MyResult, NotificationPrefs } from '@/lib/types';

export default function Profile() {
  const { user, setName: saveName, signOut, deleteAccount } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [results, setResults] = useState<MyResult[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [delError, setDelError] = useState('');
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [pushNote, setPushNote] = useState('');

  useFocusEffect(
    useCallback(() => {
      api.myResults().then(setResults).catch(() => {});
      api.notificationPrefs().then(setPrefs).catch(() => {});
    }, [])
  );

  async function save() {
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      await saveName(name);
      setSaved(true);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  }

  async function toggle(k: keyof NotificationPrefs) {
    if (!prefs) return;
    const next = { ...prefs, [k]: !prefs[k] };
    setPrefs(next);
    try {
      await api.setNotificationPrefs({ [k]: next[k] });
    } catch (e) {
      setPrefs(prefs);
      setError(errMsg(e));
    }
  }

  async function remove() {
    setDelError('');
    setDeleting(true);
    try {
      await deleteAccount(password); // signing out swaps the screens
    } catch (e) {
      setDelError(errMsg(e));
      setDeleting(false);
    }
  }

  if (!user) return null;
  const certs = results.filter((r) => r.completed);

  return (
    <Screen>
      <Card accent={C.primary}>
        <Row>
          <View style={{ width: 52, height: 52, borderRadius: 18, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Body size={22} bold color="#fff">{user.name.slice(0, 1).toUpperCase()}</Body>
          </View>
          <View style={{ flex: 1 }}>
            <Body size={18} bold>{user.name}</Body>
            <Sub>{user.email}</Sub>
          </View>
          {user.role === 'admin' ? <Badge label="Admin" tone="primary" /> : null}
        </Row>
      </Card>

      <Card>
        <H2>My certificates</H2>
        {certs.length === 0 ? <Sub size={14}>Finish a contest (answer at least half of the questions) to earn certificates.</Sub> : null}
        {certs.map((r, i) => (
          <View key={r.contestId} style={{ gap: 6 }}>
            {i > 0 ? <Divider /> : null}
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Body size={15} bold>{r.title}</Body>
                <Sub>#{r.rank} of {r.participants} · {r.percent}% · {fmtDate(r.endedAt)}</Sub>
              </View>
              <Button small variant="secondary" icon={Award} label="Open" onPress={() => router.push({ pathname: '/certificate/[id]', params: { id: String(r.contestId) } })} />
            </Row>
          </View>
        ))}
      </Card>

      <Card>
        <H2>Notifications</H2>
        <Sub size={13}>Choose what we may send you. Payment and booking updates are always sent.</Sub>
        {prefs ? (
          <Row style={{ flexWrap: 'wrap' }}>
            <Chip label="Contests" active={prefs.contests} onPress={() => toggle('contests')} />
            <Chip label="Sessions" active={prefs.sessions} onPress={() => toggle('sessions')} />
            <Chip label="Daily nudge" active={prefs.daily} onPress={() => toggle('daily')} />
            <Chip label="News" active={prefs.news} onPress={() => toggle('news')} />
          </Row>
        ) : null}
        {pushNote ? <Sub size={13}>{pushNote}</Sub> : null}
        <Button small variant="secondary" icon={Bell} label="Enable on this phone" onPress={async () => setPushNote(pushStatusText(await registerForPush()))} />
      </Card>

      <Card>
        <H2>Your name</H2>
        <Sub size={13}>Shown on leaderboards and certificates.</Sub>
        <Field label="Display name" value={name} onChangeText={(v) => { setName(v); setSaved(false); }} />
        <ErrorText>{error}</ErrorText>
        <Button small label={saved ? 'Saved' : 'Save name'} onPress={save} loading={saving} disabled={name.trim() === user.name || name.trim().length < 2} />
      </Card>

      {user.role === 'admin' ? <Button variant="secondary" icon={Shield} label="Admin panel" onPress={() => router.push('/admin')} /> : null}
      <Button variant="danger" icon={LogOut} label="Sign out" onPress={() => void signOut()} />

      <Row style={{ justifyContent: 'center' }}>
        <Button small variant="ghost" label="Terms" onPress={() => router.push('/terms')} />
        <Button small variant="ghost" label="Privacy" onPress={() => router.push('/privacy')} />
      </Row>

      <Card>
        <H2>Delete account</H2>
        <Sub size={13}>Permanently removes your account, results, certificates and bookings. This cannot be undone.</Sub>
        {confirming ? (
          <>
            <Field label="Enter your password to confirm" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
            <ErrorText>{delError}</ErrorText>
            <Row>
              <View style={{ flex: 1 }}><Button small variant="danger" icon={Trash2} label="Delete my account" onPress={remove} loading={deleting} disabled={password.length === 0} /></View>
              <Button small variant="ghost" label="Cancel" onPress={() => { setConfirming(false); setPassword(''); setDelError(''); }} />
            </Row>
          </>
        ) : (
          <Button small variant="danger" label="Delete account" onPress={() => setConfirming(true)} />
        )}
      </Card>
    </Screen>
  );
}
