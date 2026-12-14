import type { FleetTask } from '../../fleet-types';
import type { PoolRecord } from './keys';

/** Synthetic keys and tasks for the screenshot harness. No secrets are included. */
export function fleetFixture(now: number): { keys: PoolRecord[]; tasks: FleetTask[] } {
  const keys: PoolRecord[] = [
    { id: 'fx-key-1', provider: 'openai', label: 'OpenAI 1', mask: '••••7Q2x', fingerprint: 'fx1', enabled: true, requests: 46, tokens: 182_400, rateLimits: 0, failures: 0, lastUsed: now - 40_000 },
    { id: 'fx-key-2', provider: 'openai', label: 'OpenAI 2', mask: '••••Lm9a', fingerprint: 'fx2', enabled: true, requests: 39, tokens: 150_900, rateLimits: 2, failures: 0, lastUsed: now - 90_000, cooldownUntil: now + 42_000 },
    { id: 'fx-key-3', provider: 'openrouter', label: 'OpenRouter 1', mask: '••••pW04', fingerprint: 'fx3', enabled: true, requests: 12, tokens: 61_200, rateLimits: 0, failures: 0, lastUsed: now - 10_000 },
    { id: 'fx-key-4', provider: 'anthropic', label: 'Anthropic 1', mask: '••••c8Kd', fingerprint: 'fx4', enabled: false, disabledReason: 'The provider rejected this key. Check it, then choose Turn on.', requests: 0, tokens: 0, rateLimits: 0, failures: 0 },
  ];
  const base = {
    provider: 'openai' as const, model: 'gpt-5-mini', maxTurns: 40, healthNote: '', interventions: 0, stalls: 0, consecutiveErrors: 0,
    autonomy: 'review' as const, createdAt: now - 3_600_000, updatedAt: now - 20_000, lastActivity: now - 20_000,
  };
  const turns = [
    { index: 1, at: now - 900_000, keyLabel: 'OpenAI 1', nudge: 'Begin with the first concrete step toward the goal.', status: 'done' as const,
      text: 'Listed the billing service modules and mapped the retry paths in the payment capture flow. The retry policy lives in the gateway client. Next, read the refund path.', tokens: 2140 },
    { index: 2, at: now - 600_000, keyLabel: 'OpenAI 2', nudge: 'Continue with the next concrete step toward the goal.', status: 'stalled' as const, text: '', tokens: 0 },
    { index: 3, at: now - 420_000, keyLabel: 'OpenAI 1', nudge: 'Continue with the next concrete step toward the goal.', status: 'done' as const,
      text: 'Refund path reviewed. Two retries can run after a timeout without an idempotency key. Recorded both in the findings draft.', tokens: 1980 },
  ];
  const tasks: FleetTask[] = [
    { ...base, id: 'fx-task-1', title: 'Audit billing retries', goal: 'Audit the billing service for retry bugs and write the findings to a markdown report.',
      status: 'running', health: 'healthy', checkpoint: 'Done: mapped the retry paths and read the refund flow.\nRemaining: check webhook replay and write the report.',
      turns, pendingNudge: 'Continue with the next concrete step toward the goal.', lastActivity: now - 8_000,
      guidance: ['Leave the webhook code alone. Only report on it.'] },
    { ...base, id: 'fx-task-2', title: 'Summarize release notes', goal: 'Summarize the release notes for version 1.1 into five short bullets for the changelog.',
      status: 'needs-attention', health: 'drifting', healthNote: 'The last two replies do not mention the goal.',
      checkpoint: '', turns: [], pendingNudge: '', error: 'The task kept drifting from the goal after 6 corrections.', autonomy: 'review' as const, createdAt: now - 7_200_000 },
    { ...base, id: 'fx-task-3', title: 'Check fixture coverage', goal: 'List the test files that cover the import path and note any gaps.',
      status: 'done', health: 'finished', healthNote: 'The goal is complete.', checkpoint: 'Done: all import tests listed.', turns: [], pendingNudge: '',
      autonomy: 'review' as const, createdAt: now - 10_800_000 },
    { ...base, id: 'fx-task-4', title: 'Draft onboarding copy', goal: 'Draft three sentences of onboarding copy for the sync feature.', status: 'waiting-key',
      health: 'healthy', healthNote: 'All keys are resting. The next one is free in 42 seconds.', checkpoint: '', turns: [], pendingNudge: '', autonomy: 'review' as const, createdAt: now - 1_200_000 },
  ];
  return { keys, tasks };
}
