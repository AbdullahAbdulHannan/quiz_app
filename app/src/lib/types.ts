export type Role = 'user' | 'admin';
export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export type Phase = 'upcoming' | 'lobby' | 'live' | 'finished';

export interface ContestSummary {
  id: number;
  title: string;
  description: string;
  category: string;
  startAt: number;
  perQuestionSeconds: number;
  questionCount: number;
  players: number;
  joined: boolean;
  phase: Phase;
  endsAt: number;
  // only on finished contests the player took part in
  myRank?: number | null;
  myScore?: number;
  myPercent?: number;
  completed?: boolean;
}

export interface LeaderRow {
  rank: number;
  userId: string;
  name: string;
  score: number;
  correct: number;
  answered: number;
  percent: number;
}

export interface ReviewItem {
  id: number;
  text: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  myChoice: number | null;
  points: number;
}

export interface ContestState {
  serverTime: number;
  contest: ContestSummary;
  phase: Phase;
  joined: boolean;
  total: number;
  startsInMs?: number;
  lobbyEndsAt?: number;
  lobbyMinutes?: number;
  registered?: number;
  present?: number;
  index?: number;
  questionEndsAt?: number;
  question?: { id: number; text: string; options: string[] };
  myChoice?: number | null;
  leaderboard?: LeaderRow[];
  participants?: number;
  myRank?: number | null;
  myScore?: number;
  myPercent?: number;
  completed?: boolean;
  review?: ReviewItem[];
}

export interface Certificate {
  certNo: string;
  name: string;
  contestId: number;
  contestTitle: string;
  category: string;
  date: number;
  rank: number;
  participants: number;
  correct: number;
  total: number;
  percent: number;
  points: number;
  topPercent: number;
}

export interface MyResult {
  contestId: number;
  title: string;
  category: string;
  endedAt: number;
  rank: number;
  participants: number;
  score: number;
  percent: number;
  completed: boolean;
}

export type SessionStatus = 'unpaid' | 'pending' | 'confirmed' | 'rejected' | 'completed' | 'cancelled';

export interface TutorSession {
  id: number;
  topic: string;
  notes: string;
  durationMin: number;
  startAt: number;
  status: SessionStatus;
  meetingLink: string;
  hasLink: boolean;
  canJoin: boolean;
  joinOpensAt: number;
  joinClosesAt: number;
  rating: number | null;
  review: string;
  holdUntil: number;
  createdAt: number;
}

export interface HomeSummary {
  name: string;
  stats: { played: number; completed: number; bestRank: number | null; avgPercent: number; totalPoints: number; podiums: number };
  active: ContestSummary[];
  recent: MyResult[];
  nextSession: TutorSession | null;
}

export interface SessionType {
  minutes: number;
  pricePkr: number;
  priceUsd: number;
  cardReady: boolean;
}

export interface AppConfig {
  instructions: string;
  cardEnabled: boolean;
  supportEmail: string;
  minAnsweredPercent: number;
  shareUrl: string;
  lobbyMinutes: number;
  joinEarlyMinutes: number;
  sessionTypes: SessionType[];
}

export interface AdminStats {
  users: number;
  contests: number;
  participations: number;
  pendingPayments: number;
  upcomingSessions: number;
  revenuePkr: number;
  revenueUsd: number;
}

export interface QuestionDraft {
  text: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface ContestDraft {
  title: string;
  description: string;
  category: string;
  startAt: number;
  perQuestionSeconds: number;
  status: 'draft' | 'published';
  questions: QuestionDraft[];
}

export interface AdminContestRow {
  id: number;
  title: string;
  category: string;
  startAt: number;
  status: 'draft' | 'published';
  perQuestionSeconds: number;
  questionCount: number;
  players: number;
}

export interface AdminLeaderRow extends LeaderRow {
  flags: number;
}

export interface AdminOrder {
  id: number;
  sessionId: number;
  amountPkr: number;
  amountUsd: number;
  method: 'manual' | 'card';
  status: 'awaiting' | 'pending' | 'paid' | 'rejected';
  payerReference: string;
  createdAt: number;
  userName: string;
  userEmail: string;
}

export interface AdminSession extends TutorSession {
  userName: string;
  userEmail: string;
  paid: number;
}

// AI chat types live in src/disabled/ai.tsx until the feature is switched on.

export interface NotificationPrefs {
  contests: boolean;
  sessions: boolean;
  daily: boolean;
  news: boolean;
}

export interface Broadcast {
  id: number;
  title: string;
  body: string;
  audience: 'all' | 'contest' | 'admins';
  contestId: number | null;
  devices: number;
  createdAt: number;
}
