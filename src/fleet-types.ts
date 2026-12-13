import type { ProviderKind } from './shared';

export type FleetKeyState = 'ready' | 'busy' | 'cooling' | 'disabled';

/** A saved API key. The secret itself lives in encrypted storage and never appears here. */
export interface FleetKey {
  id: string;
  provider: ProviderKind;
  label: string;
  /** Last four characters only, for recognition. */
  mask: string;
  baseUrl?: string;
  enabled: boolean;
  disabledReason?: string;
  requests: number;
  tokens: number;
  rateLimits: number;
  failures: number;
  lastUsed?: number;
  cooldownUntil?: number;
  state: FleetKeyState;
}

export type FleetTaskStatus = 'queued' | 'waiting-key' | 'running' | 'paused' | 'needs-attention' | 'done' | 'stopped';
export type FleetHealth = 'healthy' | 'stalled' | 'drifting' | 'looping' | 'finished';

export interface FleetTurn {
  index: number;
  at: number;
  keyLabel: string;
  /** The instruction sent before this turn. */
  nudge: string;
  status: 'done' | 'stalled' | 'failed';
  text: string;
  tokens: number;
}

/**
 * How a task with a workspace may change files and run commands.
 * 'review' waits for the owner to approve each change. 'auto' applies changes without asking;
 * the owner must confirm a warning before choosing it.
 */
export type FleetAutonomy = 'review' | 'auto';

/** One change or command waiting for the owner. Only the request is stored, never the result. */
export interface FleetApproval {
  id: string;
  kind: 'write_file' | 'edit_file' | 'run_command';
  summary: string;
  digest?: string;
  /** Preview text shown to the owner: the new file excerpt or the command. */
  detail: string;
  params: Record<string, string | number>;
  requestedAt: number;
}

export interface FleetTask {
  id: string;
  title: string;
  goal: string;
  provider: ProviderKind | 'any';
  model: string;
  /** Folder the task may read and change. Absent for text-only tasks. */
  workspace?: string;
  workspaceId?: string;
  autonomy: FleetAutonomy;
  question?: string;
  approval?: FleetApproval;
  maxTurns: number;
  status: FleetTaskStatus;
  health: FleetHealth;
  healthNote: string;
  checkpoint: string;
  turns: FleetTurn[];
  interventions: number;
  stalls: number;
  consecutiveErrors: number;
  /** The instruction to send with the next turn. */
  pendingNudge: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
  lastActivity: number;
  /** When a stalled or failed task may be tried again. Kept in memory only. */
  retryAt?: number;
}

export interface FleetTotals {
  keys: number;
  ready: number;
  cooling: number;
  requests: number;
  tokens: number;
  rateLimits: number;
  running: number;
  queued: number;
}

export interface FleetSnapshot {
  now: number;
  concurrency: number;
  keys: FleetKey[];
  tasks: FleetTask[];
  totals: FleetTotals;
}

export const fleetLimits = {
  maxKeys: 50,
  minConcurrency: 1,
  maxConcurrency: 50,
  defaultConcurrency: 8,
  maxTurns: 200,
  defaultTurns: 40,
  maxGoalLength: 8000,
  maxTitleLength: 120,
  maxKeyLength: 512,
} as const;
