export type Handedness = 'right' | 'left';
export type CameraAngle = 'dtl' | 'faceOn'; // dtl = 後方 (down the line), faceOn = 正面

export interface User {
  id: string;
  name: string;
  heightCm: number | null;
  handedness: Handedness;
  clubs: string[];
  bestSwingIds: Partial<Record<CameraAngle, string>>;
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
  keyframes: Blob[]; // address, top, impact, finish
  landmarks: unknown; // filled in by the pose module (stage 2)
  phases: unknown;
  metrics: unknown;
  createdAt: number;
}

export interface CoachReply {
  id: string;
  target: { kind: 'swing' | 'session'; id: string };
  userId: string;
  content: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  inputTokens: number;
  outputTokens: number;
  createdAt: number;
}

export type IssueStatus = 'open' | 'improving' | 'resolved' | 'relapsed';

export interface Issue {
  id: string;
  userId: string;
  angle: CameraAngle;
  metric: string;
  name: string;
  source: 'auto' | 'coach';
  status: IssueStatus;
  firstSessionId: string;
  resolvedAt: number | null;
  history: { sessionId: string; median: number }[];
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
