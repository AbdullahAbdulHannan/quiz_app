import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import { api } from './api';
import { APP_NAME } from './brand';
import type { ContestSummary, TutorSession } from './types';

// Notifications are native-only. On the web build every function below quietly does nothing.
const native = Platform.OS !== 'web';
const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
// Remote push was removed from Expo Go on Android in SDK 53: it needs a development build.
// Local reminders (scheduled on the phone) still work everywhere.
const remoteSupported = native && Device.isDevice && !(isExpoGo && Platform.OS === 'android');

type N = typeof import('expo-notifications');
let mod: N | null = null;
function N(): N | null {
  if (!native) return null;
  if (!mod) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      mod = require('expo-notifications') as N;
    } catch {
      return null;
    }
  }
  return mod;
}

let lastToken = '';

// Call once at app start: how notifications look while the app is open, and the Android channel.
export async function setupNotifications(): Promise<void> {
  const n = N();
  if (!n) return;
  n.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
  if (Platform.OS === 'android') {
    await n.setNotificationChannelAsync('default', { name: 'Contests and sessions', importance: n.AndroidImportance.HIGH, vibrationPattern: [0, 200, 100, 200] });
  }
}

async function askPermission(n: N): Promise<boolean> {
  const cur = await n.getPermissionsAsync();
  if (cur.granted) return true;
  if (!cur.canAskAgain) return false;
  return (await n.requestPermissionsAsync()).granted;
}

// After sign-in: ask permission, get this phone's Expo push token and store it for the signed-in user.
// Returns a short status the Profile screen can show.
export async function registerForPush(): Promise<'ok' | 'denied' | 'unsupported' | 'no-project'> {
  const n = N();
  if (!n) return 'unsupported';
  try {
    if (!(await askPermission(n))) return 'denied';
    if (!remoteSupported) return 'unsupported';
    const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId ?? (Constants as any).easConfig?.projectId;
    if (!projectId) return 'no-project';
    const { data } = await n.getExpoPushTokenAsync({ projectId });
    await api.registerPushToken(data, Platform.OS);
    lastToken = data;
    return 'ok';
  } catch {
    return 'unsupported';
  }
}

// Before sign-out: stop pushes for this user on this phone, and drop reminders scheduled for them.
export async function unregisterPush(): Promise<void> {
  const n = N();
  if (!n) return;
  try {
    if (lastToken) await api.unregisterPushToken(lastToken);
  } catch {
    /* best effort */
  }
  lastToken = '';
  try {
    await n.cancelAllScheduledNotificationsAsync();
  } catch {
    /* ignore */
  }
}

// Opens the screen a notification points at (the server puts data.url on each push).
export function onNotificationTap(go: (url: string) => void): () => void {
  const n = N();
  if (!n) return () => undefined;
  const open = (r: { notification: { request: { content: { data?: Record<string, unknown> } } } } | null | undefined) => {
    const url = r?.notification.request.content.data?.url;
    if (typeof url === 'string' && url.startsWith('/')) go(url);
  };
  void n.getLastNotificationResponseAsync().then(open).catch(() => undefined);
  const sub = n.addNotificationResponseReceivedListener(open);
  return () => sub.remove();
}

// ---- local reminders: work in Expo Go and without any server, for contests the player joined and confirmed sessions.
async function schedule(n: N, id: string, at: number, title: string, body: string, url: string) {
  if (at <= Date.now() + 5000) {
    await n.cancelScheduledNotificationAsync(id).catch(() => undefined);
    return;
  }
  await n.scheduleNotificationAsync({
    identifier: id,
    content: { title, body, data: { url }, sound: 'default' },
    trigger: { type: n.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: 'default' },
  });
}

export async function syncReminders(contests: ContestSummary[], sessions: TutorSession[]): Promise<void> {
  const n = N();
  if (!n) return;
  try {
    if (!(await n.getPermissionsAsync()).granted) return;
    let prefs = { contests: true, sessions: true };
    try {
      prefs = await api.notificationPrefs();
    } catch {
      /* offline: keep defaults */
    }
    for (const c of contests) {
      if (!c.joined) continue;
      const url = `/contest/${c.id}`;
      const on = prefs.contests;
      const ids = [`c${c.id}-10`, `c${c.id}-0`];
      if (!on) {
        await Promise.all(ids.map((i) => n.cancelScheduledNotificationAsync(i).catch(() => undefined)));
        continue;
      }
      await schedule(n, ids[0], c.startAt - 10 * 60_000, `${c.title} starts in 10 minutes`, 'Get ready. The lobby opens at the start time.', url);
      await schedule(n, ids[1], c.startAt, `${c.title} lobby is open`, 'Join now. The first question comes in a few minutes.', url);
    }
    for (const s of sessions) {
      if (s.status !== 'confirmed') continue;
      const ids = [`s${s.id}-60`, `s${s.id}-open`];
      if (!prefs.sessions) {
        await Promise.all(ids.map((i) => n.cancelScheduledNotificationAsync(i).catch(() => undefined)));
        continue;
      }
      await schedule(n, ids[0], s.startAt - 60 * 60_000, 'Tutoring session in 1 hour', s.topic, '/tutor');
      await schedule(n, ids[1], s.joinOpensAt, 'You can join your session now', `${s.topic}: open ${APP_NAME} and tap Join Google Meet.`, '/tutor');
    }
  } catch {
    /* reminders are a convenience, never block the screen */
  }
}

export const pushStatusText = (s: Awaited<ReturnType<typeof registerForPush>>) =>
  s === 'ok'
    ? 'Notifications are on for this phone.'
    : s === 'denied'
      ? 'Notifications are blocked. Turn them on in your phone settings.'
      : s === 'no-project'
        ? 'Push is not configured yet (EAS project id missing). Reminders on this phone still work.'
        : 'Remote push needs a development build (not Expo Go on Android). Reminders on this phone still work.';
