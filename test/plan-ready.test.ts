import { describe, expect, it } from 'vitest';
import { planReady } from '../src/main/bridge/host';
import { currentPlan, type Message, type Thread } from '../src/shared';

const first: Message = { id: 'a', role: 'assistant', status: 'done', text: '1. Inspect the project.' };
function folder(...messages: Message[]): Thread {
  return { id: 't', title: 'Plan', mode: 'plan', updated: 1, messages: [first, ...messages] };
}

describe('the plan offered to Act', () => {
  it.each(['cancelled', 'error', 'streaming'] as const)('does not revive an older plan when the latest reply has status %s', status => {
    const thread = folder({ id: 'b', role: 'assistant', status, text: '1. Partially revised.' });
    expect(planReady(thread, false)).toBe(false);
    expect(currentPlan(thread)).toBeUndefined();
  });

  it('waits for a fresh numbered plan after feedback or an unanswered tool request', () => {
    const thread = folder({ id: 'b', role: 'user', text: 'Change the scope.' });
    expect(currentPlan(thread)).toBeUndefined();
    thread.messages.push({ ...first, id: 'c', text: 'Which directory?' });
    expect(currentPlan(thread)).toBeUndefined();
    thread.messages.push({ ...first, id: 'd', text: '1. Revised.' });
    expect(currentPlan(thread)).toBe('1. Revised.');
    thread.messages.push({ id: 'e', role: 'tool', status: 'done', text: '1. File contents' });
    expect(currentPlan(thread)).toBeUndefined();
  });

  it('keeps all parts of an automatically continued plan together', () => {
    const thread = folder({ ...first, id: 'b', continuation: 1, text: '2. Check the result.' });
    expect(currentPlan(thread)).toBe('1. Inspect the project.\n\n2. Check the result.');
    expect(planReady(thread, false)).toBe(true);
    expect(planReady(thread, true)).toBe(false);
    thread.messages.push({ ...first, id: 'c', text: '1. Revised plan.' });
    expect(currentPlan(thread)).toBe('1. Revised plan.');
  });

  it('ignores summary dividers and refuses unfinished plans and pending reviews', () => {
    const thread = folder({ ...first, id: 'b', notice: 'summary', displayOnly: true, text: '1. Notes.' });
    expect(currentPlan(thread)).toBe(first.text);
    thread.steps = [{ id: 's', status: 'pending', name: 'read_file', params: { path: 'notes.md' } }];
    expect(currentPlan(thread)).toBeUndefined();
    thread.steps = [];
    thread.messages.push({ ...first, id: 'c', pausedAtLimit: true });
    expect(currentPlan(thread)).toBeUndefined();
    expect(planReady(thread, false)).toBe(false);
  });
});
