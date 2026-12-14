import { describe, expect, it } from 'vitest';
import type { FleetTask } from '../src/fleet-types';
import { fleetView, PhoneHost, type FleetBridge, type HostDeps } from '../src/main/bridge/host';
import { parseRequest, ProtocolError } from '../src/main/bridge/protocol';

const raw = (value: unknown) => Buffer.from(JSON.stringify(value));

function task(overrides: Partial<FleetTask> = {}): FleetTask {
  return {
    id: 'task-1', title: 'Audit billing', goal: 'Audit the billing service', provider: 'any', model: 'model-a', autonomy: 'review',
    maxTurns: 200, status: 'running', health: 'healthy', healthNote: '', checkpoint: '', turns: [{ index: 1, at: 500, status: 'done' } as never],
    interventions: 0, stalls: 0, consecutiveErrors: 0, pendingNudge: '', createdAt: 100, ...overrides,
  } as unknown as FleetTask;
}

function hostWith(fleet?: FleetBridge) {
  return new PhoneHost({ fleet } as unknown as HostDeps);
}

describe('fleet requests from the phone', () => {
  it('parses a fleet start with defaults for provider and title', () => {
    expect(parseRequest(raw({ id: 4, type: 'fleet.start', goal: 'Check the invoices', model: 'model-a' })))
      .toEqual({ id: 4, type: 'fleet.start', goal: 'Check the invoices', model: 'model-a', provider: 'any' });
  });

  it('refuses a blank goal, a missing model and an unknown control action', () => {
    expect(() => parseRequest(raw({ id: 1, type: 'fleet.start', goal: '  ', model: 'm' }))).toThrow(ProtocolError);
    expect(() => parseRequest(raw({ id: 1, type: 'fleet.start', goal: 'x' }))).toThrow(ProtocolError);
    expect(() => parseRequest(raw({ id: 1, type: 'fleet.control', task: 'task-1', action: 'delete' }))).toThrow('Choose pause, resume or stop.');
  });

  it('parses pause, resume and stop for a fleet task', () => {
    expect(parseRequest(raw({ id: 2, type: 'fleet.control', task: 'task-1', action: 'pause' }))).toMatchObject({ type: 'fleet.control', action: 'pause' });
    expect(parseRequest(raw({ id: 3, type: 'fleet.list' }))).toEqual({ id: 3, type: 'fleet.list' });
  });
});

describe('fleet views for the phone', () => {
  it('shows only the fields a phone needs', () => {
    expect(Object.keys(fleetView(task())).sort()).toEqual(['goal', 'health', 'healthNote', 'id', 'maxTurns', 'model', 'provider', 'status', 'title', 'turns', 'updated'].sort());
    expect(fleetView(task())).toMatchObject({ id: 'task-1', turns: 1, updated: 500 });
    expect(fleetView(task({ budgetMs: 7_800_000, budgetUsedMs: 600_000 })).budget).toBe('2 h left');
    expect(fleetView(task({ budgetMs: 60_000, budgetUsedMs: 60_000 })).budget).toBe('Time budget used');
  });

  it('cannot list or control tasks in unshared folders', () => {
    const host = new PhoneHost({ allows: (folder: string) => folder === 'shared',
      fleet: { tasks: () => [task({workspace: 'private'}), task({id: 'two', workspace: 'shared'}),
        task({ id: 'copy', workspace: 'data/worktrees/c', worktree: { root: 'data/worktrees/c', branch: 'orbit/c-123456', source: 'shared' } }),
        task({ id: 'hidden-copy', workspace: 'data/worktrees/d', worktree: { root: 'data/worktrees/d', branch: 'orbit/d-123456', source: 'private' } })] } } as unknown as HostDeps);
    // A task in a separate copy is shared by the folder it was copied from.
    expect(host.fleetTasks().map(item => item.id)).toEqual(['two', 'copy']);
    expect(() => host.controlFleet('task-1', 'resume')).toThrow('not shared');
  });

  it('shortens long goals and notes', () => {
    const view = fleetView(task({ goal: 'g'.repeat(900), healthNote: 'n'.repeat(400) }));
    expect(view.goal).toHaveLength(500);
    expect(view.healthNote).toHaveLength(200);
  });

  it('lists, starts and controls fleet tasks through the fleet, and refuses when there is none', async () => {
    const calls: string[] = [];
    const fleet: FleetBridge = {
      tasks: () => [task()],
      start: async input => { calls.push('start:' + input.goal); return task({ id: 'task-2', goal: input.goal }); },
      control: (id, action) => { calls.push(action + ':' + id); },
    };
    const host = hostWith(fleet);
    expect(host.fleetTasks().map(item => item.id)).toEqual(['task-1']);
    expect((await host.startFleet({ goal: 'Check invoices', model: 'model-a', provider: 'any' })).id).toBe('task-2');
    host.controlFleet('task-1', 'pause');
    expect(calls).toEqual(['start:Check invoices', 'pause:task-1']);
    expect(() => hostWith().fleetTasks()).toThrow('not running on this PC');
  });
});
