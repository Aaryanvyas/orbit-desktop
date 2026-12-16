import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { FleetTask } from '../src/fleet-types';
import { parseHeadlessArgs, runHeadless, type HeadlessFleet } from '../src/main/headless';

it('requires bare flags for interactive answers and automatic edits', () => {
  const args = ['orbit', '--task', 'Check notes', '--model', 'm', '--folder', '.'];
  expect(parseHeadlessArgs([...args, '--interactive'])).toMatchObject({ interactive: true, auto: false });
  expect(parseHeadlessArgs([...args, '--auto', 'false'])).toMatchObject({ error: expect.stringContaining('does not take a value') });
  for (const flag of ['--interactive=false', '--auto=false', '--interactive=', '--auto=0']) {
    expect(parseHeadlessArgs([...args, flag])).toMatchObject({ error: expect.stringContaining('does not take a value') });
  }
});

let data: string;
beforeEach(async () => { data = await mkdtemp(join(tmpdir(), 'orbit-terminal-')); });
afterEach(async () => { await rm(data, { recursive: true, force: true, maxRetries: 3 }); });

interface Scenario {
  interactive?: boolean;
  inputTTY?: boolean;
  outputTTY?: boolean;
  answer?: string;
  typeahead?: string;
  noRawMode?: boolean;
  waiting?: Partial<FleetTask>;
  after?: 'stale' | 'same' | 'next';
}

async function run(options: Scenario = {}) {
  const rawModes: boolean[] = [];
  const input = Object.assign(new PassThrough(), { isTTY: options.inputTTY ?? true,
    setRawMode: options.noRawMode ? undefined : (raw: boolean) => { rawModes.push(raw); } });
  if (options.typeahead) input.write(options.typeahead);
  const output = Object.assign(new PassThrough(), { isTTY: options.outputTTY ?? true });
  let prompt = '';
  let replied = false;
  output.on('data', chunk => {
    prompt += chunk.toString();
    if (!replied && prompt.includes('Reply to task')) {
      replied = true;
      setImmediate(() => input.write(options.answer ?? 'Only the summary\r'));
    }
  });
  const messages: string[] = [];
  const written: string[] = [];
  const answers: string[][] = [];
  const task: FleetTask = {
    id: 'one', title: 'Review notes', goal: 'Review notes', model: 'm', provider: 'ollama', autonomy: 'review',
    question: 'Which section?', questionRevision: 'shown', status: 'needs-attention', maxTurns: 5,
    health: 'healthy', healthNote: '', checkpoint: '', turns: [], interventions: 0, stalls: 0, consecutiveErrors: 0,
    pendingNudge: '', createdAt: 1, lastActivity: 1, updatedAt: 1, ...options.waiting,
  };
  const fleet: HeadlessFleet = {
    start: async () => undefined, dispose: async () => undefined,
    createTask: async () => task, useSavedKey: async () => undefined,
    snapshot: () => ({ now: 1, concurrency: 1, tasks: [structuredClone(task)], keys: [],
      totals: { keys: 0, ready: 0, cooling: 0, requests: 0, tokens: 0, rateLimits: 0, running: 0, queued: 0 } }),
    answer(id, text, revision) {
      answers.push([id, text, revision]);
      if (options.after === 'stale') throw new Error('No longer valid');
      if (options.after === 'next' && answers.length === 1) {
        if (options.typeahead) input.write(options.typeahead);
        task.questionRevision = 'replacement';
        replied = false;
        prompt = '';
        return;
      }
      if (options.after !== 'same') {
        task.status = 'done';
        task.question = undefined;
        task.checkpoint = 'Summary ready.';
      }
    },
  };
  const code = await runHeadless({ goal: task.goal, model: task.model, provider: 'ollama', auto: false, interactive: options.interactive ?? true },
    { userData: data, makeFleet: () => fleet, terminal: { input, output }, pollMs: 1,
      write: text => written.push(text), error: text => messages.push(text) });
  expect(input.listenerCount('data')).toBe(0);
  expect(input.listenerCount('error')).toBe(0);
  if (replied) expect(rawModes).toEqual([true, false]);
  expect(input.listenerCount('keypress')).toBe(0);
  expect(input.listenerCount('end')).toBe(0);
  if (replied) expect(input.isPaused()).toBe(true);
  input.destroy();
  output.destroy();
  return { code, prompt, answers, written, messages: messages.join('') };
}

it('submits one typed reply for the displayed revision and prints only the result', async () => {
  const result = await run();
  expect(result.code).toBe(0);
  expect(result.prompt).toContain('Which section?');
  expect(result.answers).toEqual([['one', 'Only the summary', 'shown']]);
  expect(result.written).toEqual(['Summary ready.\n']);
  expect(result.messages).not.toContain('Only the summary');
});

it('asks again when a genuinely new question has the same wording', async () => {
  const result = await run({ after: 'next' });
  expect(result.code).toBe(0);
  expect(result.answers).toEqual([['one', 'Only the summary', 'shown'], ['one', 'Only the summary', 'replacement']]);
});

it.each(['Previously typed\r', 'Partial line', 'One\rTwo\r'])('discards typeahead before and between prompts: %j', async typeahead => {
  const result = await run({ typeahead, after: 'next' });
  expect(result.code).toBe(0);
  expect(result.answers).toEqual([['one', 'Only the summary', 'shown'], ['one', 'Only the summary', 'replacement']]);
});

it.each(['same', 'stale'] as const)('never replays an answer after a %s revision', async after => {
  const result = await run({ after });
  expect(result.code).toBe(2);
  expect(result.answers).toEqual([['one', 'Only the summary', 'shown']]);
  expect(result.messages).not.toContain('Only the summary');
});

it.each(['\r', '\x03', '\x04'])('leaves the question pending on blank input or terminal cancellation', async answer => {
  const result = await run({ answer });
  expect(result.code).toBe(2);
  expect(result.answers).toEqual([]);
});

it('does not open input for background runs, pipes, partial questions or approvals', async () => {
  for (const options of [
    { interactive: false }, { inputTTY: false }, { outputTTY: false }, { noRawMode: true },
    { waiting: { questionRevision: undefined } },
    { waiting: { question: 'Question\x1b?' } },
    { waiting: { approval: { id: 'decision', kind: 'edit_file' as const, summary: 'Review file', params: {}, detail: '', requestedAt: 1 } } },
  ]) {
    const result = await run(options);
    expect(result).toMatchObject({ code: 2, prompt: '', answers: [] });
    expect(result.messages).not.toContain('\x1b');
  }
});
