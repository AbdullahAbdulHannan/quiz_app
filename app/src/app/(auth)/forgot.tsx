import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { KeyRound } from 'lucide-react-native';
import { Body, Button, ErrorText, Field, H1, IconChip, Notice, Sub } from '@/components/ui';
import { errMsg } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { C } from '@/lib/theme';

export default function Forgot() {
  const { sendResetCode, resetPassword } = useAuth();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function sendCode() {
    setError('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter a valid email');
    setBusy(true);
    try {
      await sendResetCode(email);
      setStep('code');
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    setError('');
    setBusy(true);
    try {
      await resetPassword(email, code, password); // verifying the code signs the user in, which swaps the screens
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 16, flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
          <View style={{ gap: 10 }}>
            <IconChip icon={KeyRound} size={52} />
            <H1>Reset your password</H1>
            <Sub size={15}>{step === 'email' ? 'Enter your account email and we will send you a 6-digit code.' : `We sent a code to ${email.trim()}. It works for a short time only.`}</Sub>
          </View>

          {step === 'email' ? (
            <>
              <Field label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com" autoCapitalize="none" keyboardType="email-address" autoComplete="email" onSubmitEditing={sendCode} />
              <ErrorText>{error}</ErrorText>
              <Button label="Send code" onPress={sendCode} loading={busy} />
            </>
          ) : (
            <>
              <Notice>No email? Check your spam folder, or go back and try again.</Notice>
              <Field label="6-digit code" value={code} onChangeText={setCode} placeholder="123456" keyboardType="number-pad" maxLength={6} />
              <Field label="New password" value={password} onChangeText={setPassword} placeholder="At least 8 characters" secureTextEntry autoComplete="new-password" onSubmitEditing={reset} />
              <ErrorText>{error}</ErrorText>
              <Button label="Set new password" onPress={reset} loading={busy} />
              <Button variant="ghost" label="Use a different email" onPress={() => { setStep('email'); setCode(''); setError(''); }} />
            </>
          )}
          <Button variant="ghost" label="Back to sign in" onPress={() => router.back()} />
          <Body color="transparent">.</Body>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
