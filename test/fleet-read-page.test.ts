import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FleetService } from '../src/main/fleet/service';
import { sanitizeTask, sanitizeSchedule } from '../src/main/fleet/store';
import { parseHeadlessArgs, runHeadless } from '../src/main/headless';
import type { PageReader } from '../src/main/read-page';

vi.mock('electron', () => ({ safeStorage: {} }));
const readPage = 'https://news.example.com/week';
const allowOrigin = 'https://news.example.com';
const proposal = { provider: 'ollama', model: 'sample', goal: 'Summarize the public bulletin', readPage };
const snippet = 'Public bulletin: the library opens at 9.';
const reader = vi.fn<PageReader>();
const provider = vi.fn();
const secrets = { read: vi.fn(), store: vi.fn(), forget: vi.fn() };
const browser = vi.fn();
let directory: string;
let service: FleetService;
let enabled: boolean;
const task = () => service.snapshot().tasks[0];

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'orbit-page-'));
  enabled = true;
  reader.mockReset().mockResolvedValue(snippet);
  provider.mockReset().mockImplementation(() => {
    const data = { choices: [{ delta: { content: 'See opening times.\nSTATUS: DONE' } }] };
    return new Response('data: ' + JSON.stringify(data) + '\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
  });
  vi.stubGlobal('fetch', provider);
  service = new FleetService({ directory, userData: directory, secrets, browser, pageReader: () => enabled ? reader : undefined });
});
afterEach(async () => {
  await service.dispose();
  await rm(directory, { recursive: true, force: true, maxRetries: 3 });
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('one page, one task', () => {
  it('does not read or contact the provider before review, and passes text without tools or a saved page body', async () => {
    await service.start();
    const { id, approval } = await service.createTask(proposal);
    expect(task().status).toBe('needs-attention');
    expect(reader).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
    expect(() => service.approve(id, 'old-review', true)).toThrow('Nothing');
    service.approve(id, approval!.id, true);
    expect(() => service.approve(id, approval!.id, true)).toThrow('Nothing');
    await vi.waitFor(() => expect(task().status).toBe('done'), { timeout: 5500 });
    expect(reader).toHaveBeenCalledExactlyOnceWith(readPage, expect.any(AbortSignal));
    expect(provider).toHaveBeenCalledTimes(1);
    const request = JSON.parse(provider.mock.calls[0][1].body);
    expect(request.tools).toBeUndefined();
    expect(JSON.stringify(request.messages)).toContain(snippet);
    expect(JSON.stringify(task())).not.toContain(snippet);
    expect(browser).not.toHaveBeenCalled();
    expect(secrets.read).not.toHaveBeenCalled();
    await service.dispose();
    expect(await readFile(join(directory, 'fleet', 'tasks', id + '.json'), 'utf8')).not.toContain(snippet);
  }, 10_000);

  it.each(['answer', 'continue', 'unavailable'] as const)('spends a decision on one model request: %s', async outcome => {
    provider.mockImplementationOnce(() => {
      if (outcome === 'unavailable') throw new Error('Temporarily unavailable');
      const content = outcome === 'answer' ? 'Open at nine.' : 'One part.\nSTATUS: CONTINUE';
      const data = { choices: [{ delta: { content } }] };
      return new Response('data: ' + JSON.stringify(data) + '\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
    });
    await service.start();
    const { id, approval } = await service.createTask(proposal);
    service.approve(id, approval!.id, true);
    await vi.waitFor(() => {
      expect(provider).toHaveBeenCalledTimes(1);
      expect(task().status).toBe(outcome === 'answer' ? 'done' : 'needs-attention');
    }, { timeout: 5500 });
    if (outcome !== 'answer') {
      expect(task().approval?.params.url).toBe(readPage);
      expect(task().approval?.id).not.toBe(approval!.id);
      expect(task().retryAt).toBeUndefined();
    }
    expect(reader).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(provider.mock.calls[0][1])).toContain('Answer in one reply');
  }, 10_000);

  it('stops on decline, asks again on Resume and never trusts a restored review id or grants control', async () => {
    const { id, approval } = await service.createTask(proposal);
    service.approve(id, approval!.id, false);
    expect(task().status).toBe('stopped');
    service.control(id, 'resume');
    const current = task();
    expect(current.approval?.id).not.toBe(approval!.id);
    const afterRestart = sanitizeTask({ ...current, status: 'running', approval: undefined });
    expect(afterRestart?.approval?.id).toBeTruthy();
    expect(afterRestart?.approval?.id).not.toBe(current.approval?.id);
    expect(afterRestart?.status).toBe('needs-attention');
    const interrupted = sanitizeTask({ ...current, status: 'running', effectInFlight: true });
    expect(interrupted?.status).toBe('needs-attention');
    expect(interrupted?.approval).toBeUndefined();
    expect(interrupted?.readPage).toBe(readPage);
    expect(sanitizeTask({ ...current, browse: 'allow' })).toBeUndefined();
    expect(sanitizeTask({ ...current, workspace: 'work' })).toBeUndefined();
    expect(sanitizeTask({ ...current, readPage: 'invalid' })).toBeUndefined();
    expect(reader).not.toHaveBeenCalled();
  });

  it('requires web access both when proposing and when approving', async () => {
    const { id, approval } = await service.createTask(proposal);
    enabled = false;
    await expect(service.createTask(proposal)).rejects.toThrow('Settings');
    expect(() => service.approve(id, approval!.id, true)).toThrow('Settings');
    expect(reader).not.toHaveBeenCalled();
  });

  it('can cancel before the approved read even starts and does not revive it if web access returns', async () => {
    const { id, approval } = await service.createTask(proposal);
    service.approve(id, approval!.id, true);
    service.revokePages();
    await service.dispose();
    expect(task().status).toBe('stopped');
    expect(reader).not.toHaveBeenCalled();
  });

  it.each(['stop', 'disable'] as const)('cancels in-flight reads on %s and drops a late result', async mode => {
    let finish!: (text: string) => void;
    reader.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const { id, approval } = await service.createTask(proposal);
    service.approve(id, approval!.id, true);
    await vi.waitFor(() => expect(reader).toHaveBeenCalledTimes(1));
    if (mode === 'stop') service.control(id, 'stop');
    else { enabled = false; service.revokePages(); }
    expect(reader.mock.calls[0][1].aborted).toBe(true);
    finish(snippet);
    await service.dispose();
    expect(task().status).toBe('stopped');
    expect(provider).not.toHaveBeenCalled();
    expect(JSON.stringify(task())).not.toContain(snippet);
  });

  it('returns a fresh decision, not an automatic retry, after a failed read', async () => {
    reader.mockRejectedValueOnce(new Error('private network detail'));
    const { id, approval } = await service.createTask(proposal);
    service.approve(id, approval!.id, true);
    await vi.waitFor(() => expect(task().approval?.id).toBeTruthy());
    expect(task().approval?.id).not.toBe(approval!.id);
    expect(task().error).toContain('safely');
    expect(reader).toHaveBeenCalledTimes(1);
    expect(provider).not.toHaveBeenCalled();
  });
});

describe('recurring page requests', () => {
  it('saves only the proposal, asks on each run and does not recycle an earlier approval', async () => {
    const schedule = await service.createSchedule({ ...proposal, repeat: 'daily', time: '09:00' });
    expect(sanitizeSchedule(schedule)?.task).toEqual(proposal);
    for (const extra of [{ browse: 'allow' }, { workspace: 'work' }, { readPage: 'http://local' }]) {
      expect(sanitizeSchedule({ ...schedule, task: { ...proposal, ...extra } })).toBeUndefined();
    }
    await service.controlSchedule(schedule.id, 'run');
    const first = task();
    expect(first.approval?.params.url).toBe(readPage);
    expect(reader).not.toHaveBeenCalled();
    service.approve(first.id, first.approval!.id, true);
    await vi.waitFor(() => expect(task().status).toBe('queued'));
    expect(reader).toHaveBeenCalledTimes(1);
    service.control(first.id, 'stop');
    await service.controlSchedule(schedule.id, 'run');
    const second = service.snapshot().tasks.find(item => item.id !== first.id)!;
    expect(second.status).toBe('needs-attention');
    expect(second.approval?.id).not.toBe(first.approval?.id);
    expect(() => service.approve(second.id, first.approval!.id, true)).toThrow('Nothing');
    expect(reader).toHaveBeenCalledTimes(1);
    expect(provider).not.toHaveBeenCalled();
  });

  it('rechecks Settings before a scheduled start and rejects a mixed grant', async () => {
    const input = { ...proposal, repeat: 'daily', time: '09:00' };
    await expect(service.createSchedule({ ...input, browse: 'allow' })).rejects.toThrow('without');
    const schedule = await service.createSchedule(input);
    enabled = false;
    await service.controlSchedule(schedule.id, 'run');
    expect(service.snapshot().tasks).toHaveLength(0);
    expect(service.snapshot().schedules?.[0].runs.at(-1)).toMatchObject({ result: 'failed' });
    expect(reader).not.toHaveBeenCalled();
  });
});

describe('headless page access', () => {
  const base = ['orbit', '--task', proposal.goal, '--model', 'sample', '--provider', 'ollama'];
  const flags = ['--read-page', readPage, '--allow-origin=' + allowOrigin];
  it('requires a separate exact origin, cannot combine permissions, and does not treat URLs in the task as permission', () => {
    expect(parseHeadlessArgs([...base, ...flags])).toEqual({ ...proposal, auto: false, allowOrigin });
    expect(parseHeadlessArgs(['orbit', '--task', readPage, '--model', 'm'])).not.toHaveProperty('readPage');
    for (const args of [['--read-page', readPage], ['--allow-origin', allowOrigin], ['--read-page', readPage, '--allow-origin', 'https://example.com'],
      [...flags, '--folder', 'docs'], [...flags, '--auto'], [...flags, ...flags]]) {
      expect(parseHeadlessArgs([...base, ...args])).toHaveProperty('error');
    }
  });

  it('consumes the explicit pair exactly once, even on a failed read', async () => {
    reader.mockRejectedValueOnce(new Error('Unreachable.'));
    const output: string[] = [];
    const run = (origin: string) => runHeadless({ ...proposal, auto: false, allowOrigin: origin }, {
      userData: directory, makeFleet: folder => new FleetService({ directory: folder, userData: folder, secrets, pageReader: () => reader }),
      error: message => output.push(message), write: () => undefined, pollMs: 10,
    });
    expect(await run('https://example.com')).toBe(1);
    expect(reader).not.toHaveBeenCalled();
    expect(await run(allowOrigin)).toBe(2);
    expect(reader).toHaveBeenCalledTimes(1);
    expect(provider).not.toHaveBeenCalled();
    expect(output.join('')).not.toContain('--auto');
    expect(await run(allowOrigin)).toBe(0);
    expect(reader).toHaveBeenCalledTimes(2);
    expect(provider).toHaveBeenCalledTimes(1);
  }, 10_000);
});
