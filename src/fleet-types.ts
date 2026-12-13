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

export interface FleetTask {
  id: string;
  title: string;
  goal: string;
  provider: ProviderKind | 'any';
  model: string;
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
