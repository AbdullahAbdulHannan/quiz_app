import { APP_NAME } from '@/lib/brand';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Link, router } from 'expo-router';
import { Hexagon } from 'lucide-react-native';
import { Button, ErrorText, Field, Sub } from './ui';
import { useAuth } from '@/lib/auth';
import { ApiError, errMsg } from '@/lib/api';
import { C } from '@/lib/theme';

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const { signIn, signUp, resendConfirmation } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isReg = mode === 'register';

  async function submit() {
    setError('');
    setBusy(true);
    try {
      if (isReg) {
        const r = await signUp(name, email, password);
        if (r === 'confirm-email') {
          setBusy(false);
          router.push({ pathname: '/verify', params: { email: email.trim() } });
        }
      } else await signIn(email, password);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'email_not_confirmed') {
        await resendConfirmation(email).catch(() => {});
        setBusy(false);
        router.push({ pathname: '/verify', params: { email: email.trim() } });
        return;
      }
      setError(errMsg(e));
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 16, flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <View style={{ width: 72, height: 72, borderRadius: 24, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' }}>
              <Hexagon size={38} color="#fff" fill={C.honey} />
            </View>
            <Text style={{ fontSize: 30, fontWeight: '800', color: C.ink, letterSpacing: -0.5 }}>{APP_NAME}</Text>
            <Sub size={15}>Free quiz contests, certificates, and 1-to-1 tutoring when you need help.</Sub>
          </View>

          {isReg ? <Field label="Name" value={name} onChangeText={setName} placeholder="Your name" autoComplete="name" /> : null}
          <Field label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com" autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder={isReg ? 'At least 8 characters' : 'Your password'}
            secureTextEntry
            autoComplete={isReg ? 'new-password' : 'current-password'}
            onSubmitEditing={submit}
          />
          <ErrorText>{error}</ErrorText>
          <Button label={isReg ? 'Create account' : 'Sign in'} onPress={submit} loading={busy} />
          {!isReg ? <Button variant="ghost" label="Forgot password?" onPress={() => router.push('/forgot')} /> : null}
          <View style={{ alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 6 }}>
            <Sub size={14}>{isReg ? 'Already have an account?' : 'New here?'}</Sub>
            <Link href={isReg ? '/login' : '/register'} replace style={{ color: C.primary, fontWeight: '700', fontSize: 14 }}>
              {isReg ? 'Sign in' : 'Create an account'}
            </Link>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
