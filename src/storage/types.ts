import type { ClipPose } from '../pose/analyzeClip';
import type { SwingPhases } from '../phases/phases';
import type { Metrics } from '../metrics/metrics';

export type Handedness = 'right' | 'left';
export type CameraAngle = 'dtl' | 'faceOn'; // dtl = 後方 (down the line), faceOn = 正面

export interface User {
  id: string;
  name: string;
  heightCm: number | null;
  handedness: Handedness;
  clubs: string[];
  bestSwingIds: Partial<Record<CameraAngle, string>>;
  /** Display order; Junho is seeded first. */
  createdAt?: number;
  /** Coach notes pinned as tracked problems. Optional: absent on older records. */
  issuePins?: IssuePin[];
}

export interface IssuePin {
  /** IssueKey: `${angle}:${metric}:${side}` */
  key: string;
  note: string;
  sessionId: string;
  date: string;
}

export interface Session {
  id: string;
  userId: string;
  date: string; // YYYY-MM-DD
  range: string;
  clubs: string[];
  ballCount: number | null;
  coachNote: string;
  consistency: Partial<Record<CameraAngle, number>>;
  aiSummaryId: string | null;
  createdAt: number;
}

export interface Swing {
  id: string;
  sessionId: string;
  userId: string;
  angle: CameraAngle;
  club: string;
  video: Blob | null; // null after the user deletes old videos
  thumbnail: Blob | null;
  keyframes: Blob[]; // address, top, impact, finish (stage 3)
  pose: ClipPose | null;
  /** Where this clip came from, for reference. */
  source: { name: string; start: number; end: number };
  phases: SwingPhases | null;
  metrics: Metrics | null;
  createdAt: number;
}

export interface CoachReply {
  id: string;
  target: { kind: 'swing' | 'session' | 'issue'; id: string };
  userId: string;
  /** First answer, shown as the summary. */
  content: string;
  /** Text-only transcript (images and thinking blocks aren't stored). */
  messages: { role: 'user' | 'assistant'; content: string }[];
  /** Totals across the conversation, for the monthly cost estimate. */
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens?: number;
  cacheReadTokens?: number;
  createdAt: number;
}

export type IssueStatus = 'open' | 'improving' | 'resolved' | 'relapsed';

/** Derived from sessions by `trackIssues`; rebuilt after every change, never edited directly. */
export interface Issue {
  id: string; // `${userId}:${key}`
  userId: string;
  key: string;
  angle: CameraAngle;
  metric: string;
  side: 'low' | 'high';
  limit: number;
  name: string;
  source: 'auto' | 'coach';
  coachNote: string | null;
  status: IssueStatus;
  firstSessionId: string;
  firstDate: string;
  /** Date the latest resolution happened (3 sessions in a row within range). */
  resolvedDate: string | null;
  history: { sessionId: string; date: string; median: number; out: boolean }[];
}

export interface TimelineEvent {
  id: string;
  userId: string;
  issueId: string | null;
  kind: 'found' | 'resolved' | 'relapsed' | 'milestone';
  text: string;
  date: string;
}

export interface AppSettings {
  currentUserId: string;
  apiKey: string;
  uploadKeyframes: boolean;
  lastRange: string;
}
