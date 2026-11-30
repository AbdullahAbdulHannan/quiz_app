import { SUPABASE_URL, configured, supabase } from './supabase';
import type {
  AdminContestRow, AdminOrder, AdminSession, AdminStats, AppConfig, Certificate, ContestDraft, ContestState,
  ContestSummary, HomeSummary, MyResult, TutorSession, Broadcast, NotificationPrefs,
} from './types';

export class ApiError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

export const errMsg = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong');

export const NOT_CONFIGURED =
  'The app has no Supabase settings. Put EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in app/.env, then restart with: npx expo start -c';

export function networkMessage(): string {
  if (!configured) return NOT_CONFIGURED;
  let host = SUPABASE_URL;
  try {
    host = new URL(SUPABASE_URL).host;
  } catch {
    return `EXPO_PUBLIC_SUPABASE_URL is not a valid URL: "${SUPABASE_URL}". It should look like https://abcd1234.supabase.co`;
  }
  return `Cannot reach ${host}. Check your internet connection and that the project URL in .env is correct.`;
}

function friendly(message: string, code?: string): string {
  if (/fetch|network request failed|failed to fetch/i.test(message)) return networkMessage();
  if (code === '42501' || /permission denied/i.test(message)) return 'Sign in again to continue.';
  return message;
}

// Calls a database function (public.<fn>) as the signed-in user.
export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new ApiError(friendly(error.message, error.code), error.code);
  return data as T;
}

export const api = {
  // contests
  contests: () => rpc<ContestSummary[]>('list_contests'),
  contest: (id: number) => rpc<ContestState>('contest_state', { p_id: id }),
  ping: (id: number) => rpc<ContestState>('contest_ping', { p_id: id }),
  join: (id: number) => rpc<ContestSummary>('join_contest', { p_id: id }),
  answer: (contest: number, question: number, choice: number) =>
    rpc<{ locked: boolean }>('submit_answer', { p_contest: contest, p_question: question, p_choice: choice }),
  reportScreenshot: (contest: number) => rpc<number>('report_screenshot', { p_contest: contest }),
  certificate: (id: number) => rpc<Certificate>('get_certificate', { p_id: id }),
  myResults: () => rpc<MyResult[]>('my_results'),
  home: () => rpc<HomeSummary>('home_summary'),

  // profile
  updateName: (name: string) => rpc<void>('update_my_name', { p_name: name }),
  deleteAccount: () => rpc<void>('delete_my_account'),

  // tutoring
  config: () => rpc<AppConfig>('get_app_config'),
  slots: (minutes: number, days = 7) => rpc<number[]>('session_slots', { p_minutes: minutes, p_days: days }),
  book: (topic: string, notes: string, minutes: number, startMs: number) =>
    rpc<TutorSession>('book_session', { p_topic: topic, p_notes: notes, p_minutes: minutes, p_start_ms: startMs }),
  mySessions: () => rpc<TutorSession[]>('my_sessions'),
  cancelSession: (id: number) => rpc<void>('cancel_session', { p_id: id }),
  rateSession: (id: number, rating: number, review: string) => rpc<void>('rate_session', { p_id: id, p_rating: rating, p_review: review }),
  payManual: (sessionId: number, reference: string) =>
    rpc<{ orderId: number; status: string }>('submit_manual_payment', { p_session_id: sessionId, p_reference: reference }),

  // notifications
  registerPushToken: (token: string, platform: string) => rpc<void>('register_push_token', { p_token: token, p_platform: platform }),
  unregisterPushToken: (token: string) => rpc<void>('unregister_push_token', { p_token: token }),
  notificationPrefs: () => rpc<NotificationPrefs>('get_notification_prefs'),
  setNotificationPrefs: (p: Partial<NotificationPrefs>) => rpc<void>('set_notification_prefs', { p }),
  adminSendBroadcast: (title: string, body: string, audience: 'all' | 'contest' | 'admins', contest: number | null) =>
    rpc<{ id: number; devices: number }>('admin_send_broadcast', { p_title: title, p_body: body, p_audience: audience, p_contest: contest }),
  adminBroadcasts: () => rpc<Broadcast[]>('admin_broadcasts'),

  // admin
  adminStats: () => rpc<AdminStats>('admin_stats'),
  adminContests: () => rpc<AdminContestRow[]>('admin_list_contests'),
  adminContest: (id: number) => rpc<ContestDraft & { id: number; leaderboard: AdminLeaderRow[] }>('admin_get_contest', { p_id: id }),
  adminSaveContest: (id: number | null, p: ContestDraft) => rpc<number>('admin_save_contest', { p_id: id, p }),
  adminDeleteContest: (id: number) => rpc<void>('admin_delete_contest', { p_id: id }),
  adminOrders: (status?: string) => rpc<AdminOrder[]>('admin_orders', { p_status: status ?? null }),
  adminApprove: (id: number) => rpc<unknown>('admin_approve_order', { p_id: id }),
  adminReject: (id: number) => rpc<void>('admin_reject_order', { p_id: id }),
  adminSessions: () => rpc<AdminSession[]>('admin_sessions'),
  adminSetLink: (id: number, link: string) => rpc<void>('admin_set_session_link', { p_id: id, p_link: link }),
  adminSetStatus: (id: number, status: 'completed' | 'cancelled') => rpc<void>('admin_set_session_status', { p_id: id, p_status: status }),
};

type AdminLeaderRow = import('./types').AdminLeaderRow;

// Card payment: the Edge Function creates the order and the Creem checkout link.
export async function startCardCheckout(sessionId: number): Promise<{ orderId: number; checkoutUrl: string }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new ApiError('Sign in again to continue.');
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/creem-checkout`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId }),
    });
  } catch {
    throw new ApiError(networkMessage());
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(body?.error ?? `Card payment failed (${res.status})`);
  return body;
}
