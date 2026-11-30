import { unregisterPush } from './notifications';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { ApiError, api, errMsg, networkMessage, rpc } from './api';
import type { User } from './types';

export type SignUpResult = 'signed-in' | 'confirm-email';

interface AuthValue {
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string) => Promise<SignUpResult>;
  confirmEmail: (email: string, code: string) => Promise<void>;
  resendConfirmation: (email: string) => Promise<void>;
  sendResetCode: (email: string) => Promise<void>;
  resetPassword: (email: string, code: string, password: string) => Promise<void>;
  deleteAccount: (password: string) => Promise<void>;
  signOut: () => Promise<void>;
  setName: (name: string) => Promise<void>;
}

const Ctx = createContext<AuthValue | null>(null);
const cleanEmail = (e: string) => e.trim().toLowerCase();

function authError(e: { message: string; code?: string; status?: number } | null): never {
  const code = e?.code;
  const map: Record<string, string> = {
    invalid_credentials: 'Wrong email or password.',
    email_not_confirmed: 'Confirm your email first. We sent you a code.',
    user_already_exists: 'An account with this email already exists. Sign in instead.',
    weak_password: 'Choose a stronger password (at least 8 characters).',
    otp_expired: 'That code is wrong or has expired. Request a new one.',
    over_email_send_rate_limit: 'Too many emails sent. Wait a minute and try again.',
    over_request_rate_limit: 'Too many attempts. Wait a minute and try again.',
    validation_failed: 'Enter a valid email address.',
  };
  const text = (code && map[code]) || (/fetch|network/i.test(e?.message ?? '') ? networkMessage() : e?.message || 'Something went wrong');
  throw new ApiError(text, code);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setBooting(false);
    });
    // The callback only stores the session; anything that calls Supabase happens in the effect below.
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const uid = session?.user.id ?? null;
  useEffect(() => {
    if (!uid) {
      setProfile(null);
      return;
    }
    setProfile((p) => (p && p.id === uid ? p : null));
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      rpc<User>('get_my_profile')
        .then((p) => !cancelled && setProfile(p))
        .catch(async (e: unknown) => {
          if (cancelled) return;
          const code = (e as { code?: string }).code;
          // the account no longer exists or the token is rejected: sign out. Anything else (offline, server hiccup): try again.
          if (code === '28000' || code === '42501' || /sign in/i.test(errMsg(e))) await supabase.auth.signOut({ scope: 'local' });
          else timer = setTimeout(load, 3000);
        });
    };
    load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [uid]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail(email), password });
    if (error) authError(error);
  }, []);

  const signUp = useCallback(async (name: string, email: string, password: string): Promise<SignUpResult> => {
    if (name.trim().length < 2) throw new ApiError('Enter your name');
    if (password.length < 8) throw new ApiError('Password must be at least 8 characters');
    const { data, error } = await supabase.auth.signUp({ email: cleanEmail(email), password, options: { data: { name: name.trim() } } });
    if (error) authError(error);
    return data.session ? 'signed-in' : 'confirm-email';
  }, []);

  const confirmEmail = useCallback(async (email: string, code: string) => {
    const { error } = await supabase.auth.verifyOtp({ email: cleanEmail(email), token: code.trim(), type: 'signup' });
    if (error) authError(error);
  }, []);

  const resendConfirmation = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resend({ type: 'signup', email: cleanEmail(email) });
    if (error) authError(error);
  }, []);

  const sendResetCode = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail(email));
    if (error) authError(error);
  }, []);

  const resetPassword = useCallback(async (email: string, code: string, password: string) => {
    if (password.length < 8) throw new ApiError('Password must be at least 8 characters');
    const v = await supabase.auth.verifyOtp({ email: cleanEmail(email), token: code.trim(), type: 'recovery' });
    if (v.error) authError(v.error);
    const u = await supabase.auth.updateUser({ password });
    if (u.error) authError(u.error);
  }, []);

  const deleteAccount = useCallback(async (password: string) => {
    const email = session?.user.email;
    if (!email) throw new ApiError('Sign in again to continue.');
    // ask for the password again so a borrowed, unlocked phone cannot delete the account
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) authError(error);
    await api.deleteAccount();
    await supabase.auth.signOut({ scope: 'local' });
  }, [session]);

  const signOut = useCallback(async () => {
    await unregisterPush();
    await supabase.auth.signOut({ scope: 'local' });
  }, []);

  const setName = useCallback(async (name: string) => {
    await api.updateName(name);
    setProfile((p) => (p ? { ...p, name: name.trim() } : p));
  }, []);

  // stay in the loading state until the profile is known, so a deep link is not redirected while signed-in state resolves
  const loading = booting || (!!uid && !profile);
  const user = uid ? profile : null;
  const value = useMemo(
    () => ({ user, loading, signIn, signUp, confirmEmail, resendConfirmation, sendResetCode, resetPassword, deleteAccount, signOut, setName }),
    [user, loading, signIn, signUp, confirmEmail, resendConfirmation, sendResetCode, resetPassword, deleteAccount, signOut, setName]
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}

export { errMsg };
