import 'react-native-url-polyfill/auto';
import { AppState } from 'react-native';
import { createClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '');
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const configured = SUPABASE_URL.length > 0 && KEY.length > 0;

// The publishable (anon) key is meant to ship inside the app. All data access goes through database functions
// that check who is calling, so the key alone cannot read anything private.
export const supabase = createClient(SUPABASE_URL || 'http://localhost:54321', KEY || 'missing-key', {
  auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
});

// Only refresh tokens while the app is open.
AppState.addEventListener('change', (s) => {
  if (s === 'active') void supabase.auth.startAutoRefresh();
  else void supabase.auth.stopAutoRefresh();
});
