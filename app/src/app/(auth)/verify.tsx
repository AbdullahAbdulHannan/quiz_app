import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { MailCheck } from 'lucide-react-native';
import { Button, ErrorText, Field, H1, IconChip, Notice, Sub } from '@/components/ui';
import { errMsg } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { C } from '@/lib/theme';

// Shown when the project asks new users to confirm their email with a 6-digit code.
export default function Verify() {
  const { email = '' } = useLocalSearchParams<{ email?: string }>();
  const { confirmEmail, resendConfirmation } = useAuth();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  async function confirm() {
    setError('');
    if (code.trim().length < 6) return setError('Enter the 6-digit code');
    setBusy(true);
    try {
      await confirmEmail(email, code); // success signs the user in, which swaps the screens
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  }

  async function resend() {
    setError('');
    try {
      await resendConfirmation(email);
      setSent(true);
    } catch (e) {
      setError(errMsg(e));
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 16, flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
          <View style={{ gap: 10 }}>
            <IconChip icon={MailCheck} size={52} />
            <H1>Confirm your email</H1>
            <Sub size={15}>We sent a 6-digit code to {email}. Enter it to finish creating your account.</Sub>
          </View>
          {sent ? <Notice tone="green">A new code is on its way.</Notice> : <Notice>No email? Check your spam folder.</Notice>}
          <Field label="6-digit code" value={code} onChangeText={setCode} placeholder="123456" keyboardType="number-pad" maxLength={6} onSubmitEditing={confirm} />
          <ErrorText>{error}</ErrorText>
          <Button label="Confirm" onPress={confirm} loading={busy} />
          <Button variant="ghost" label="Send a new code" onPress={resend} />
          <Button variant="ghost" label="Back" onPress={() => router.back()} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
