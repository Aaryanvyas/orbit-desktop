import { describe, expect, it } from 'vitest';
import { Fleet, type TurnRequest } from '../src/main/fleet/fleet';
import { KeyPool, fingerprintOf } from '../src/main/fleet/keys';
import type { FleetApproval } from '../src/fleet-types';

const longReply = 'Traced the retry policy through the billing service and recorded the findings. Next, review the refund path.';

function setup() {
  const clock = { now: 1_000_000 };
  const pool = new KeyPool(() => clock.now);
  pool.add({ provider: 'openai', secretFingerprint: fingerprintOf('key-0'), mask: '••••0', label: 'K0' });
  let respond: (request: TurnRequest) => Promise<{ text: string; tokens: number; toolResult?: string; approval?: FleetApproval }> =
    async () => ({ text: longReply + '\nSTATUS: CONTINUE', tokens: 10 });
  const fleet = new Fleet({
    pool,
    clock: () => clock.now,
    runTurn: request => respond(request),
  });
  return { fleet, respondWith(fn: typeof respond) { respond = fn; } };
}

const approval: FleetApproval = {
  id: '00000000-0000-4000-8000-000000000001',
  kind: 'edit_file',
  summary: 'Edit notes.md',
  detail: 'new line',
  params: { path: 'notes.md', find: 'old', replace: 'new' },
  requestedAt: 1,
};

describe('fleet approvals and tool results', () => {
  it('waits for the owner when a turn asks for a change, then continues with the result', async () => {
    const env = setup();
    env.respondWith(async () => ({ text: longReply, tokens: 5, approval }));
    const task = env.fleet.create({ goal: 'Update the notes in the workspace folder', provider: 'openai', model: 'm', workspace: 'C:/notes', autonomy: 'review' });
    env.fleet.tick();
    await env.fleet.drain();

    expect(task.status).toBe('needs-attention');
    expect(task.healthNote).toBe('Waiting for your approval.');
    expect(env.fleet.approvalOf(task.id)?.summary).toBe('Edit notes.md');

    env.fleet.beginStep(task.id);
    expect(task.approval).toBeUndefined();
    expect(task.status).toBe('paused');

    env.fleet.continueWith(task.id, 'Updated notes.md.');
    expect(task.status).toBe('queued');
    expect(task.pendingNudge).toContain('Updated notes.md.');
  });

  it('refuses to begin a step when nothing is waiting', () => {
    const env = setup();
    const task = env.fleet.create({ goal: 'Audit the billing service for retry bugs', provider: 'openai', model: 'm' });
    expect(() => env.fleet.beginStep(task.id)).toThrow('Nothing is waiting');
  });

  it('passes a tool result on to the next turn', async () => {
    const env = setup();
    env.respondWith(async () => ({ text: longReply, tokens: 5, toolResult: 'src/index.ts: 12 lines' }));
    const task = env.fleet.create({ goal: 'Review the source files in the workspace folder', provider: 'openai', model: 'm', workspace: 'C:/code' });
    env.fleet.tick();
    await env.fleet.drain();
    expect(task.pendingNudge).toContain('src/index.ts: 12 lines');
    expect(task.status).not.toBe('done');
  });

  it('does not reopen a task that has finished', () => {
    const env = setup();
    const task = env.fleet.create({ goal: 'Finish the audit of the billing service', provider: 'openai', model: 'm' });
    task.status = 'done';
    env.fleet.continueWith(task.id, 'late result');
    expect(task.status).toBe('done');
  });

  it('defaults a workspace task to asking before changes', () => {
    const env = setup();
    const task = env.fleet.create({ goal: 'Update the notes in the workspace folder', provider: 'openai', model: 'm', workspace: 'C:/notes' });
    expect(task.autonomy).toBe('review');
    expect(task.workspace).toBe('C:/notes');
  });
});

import { sanitizeTask } from '../src/main/fleet/store';

describe('fleet approvals on disk', () => {
  const base = {
    id: '00000000-0000-4000-8000-000000000ab1', title: 'Notes', goal: 'Update the notes', provider: 'openai', model: 'm',
    workspace: 'C:/notes', autonomy: 'review', status: 'needs-attention', health: 'healthy', healthNote: '', checkpoint: '',
    turns: [], maxTurns: 10, interventions: 0, stalls: 0, consecutiveErrors: 0, pendingNudge: '', createdAt: 1, updatedAt: 1, lastActivity: 1,
  };

  it('keeps a valid approval and the workspace across a restart', () => {
    const task = sanitizeTask({ ...base, approval });
    expect(task?.approval?.summary).toBe('Edit notes.md');
    expect(task?.workspace).toBe('C:/notes');
    expect(task?.autonomy).toBe('review');
  });

  it('drops a malformed approval and treats unknown autonomy as review', () => {
    const task = sanitizeTask({ ...base, autonomy: 'yolo', approval: { ...approval, kind: 'delete_everything' } });
    expect(task?.approval).toBeUndefined();
    expect(task?.autonomy).toBe('review');
  });
});
