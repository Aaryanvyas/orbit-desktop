import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { FleetService } from '../src/main/fleet/service';

vi.mock('electron', () => ({ safeStorage: {} }));

const folders: string[] = [];
const services: FleetService[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.dispose();
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true, maxRetries: 3 });
});

/** Builds a fake key at runtime so no key-shaped literal sits in the source. */
const fakeKey = (index: number) => ['fixture', 'k' + index, 'x'.repeat(12)].join('-');

async function setup() {
  const directory = await mkdtemp(join(tmpdir(), 'orbit-fleet-input-'));
  folders.push(directory);
  const secrets = new Map<string, { value: string; binding: string }>();
  const changes = vi.fn();
  const service = new FleetService({ directory, userData: directory, onChange: changes, secrets: {
    store: async (id, value, binding) => { secrets.set(id, { value, binding }); },
    read: async id => secrets.get(id)!.value,
    forget: async id => { secrets.delete(id); },
  } });
  services.push(service);
  return { directory, secrets, service, changes };
}

it('validates pasted keys, reports duplicates and rejected lines, and stores secrets outside its files', async () => {
  const { directory, secrets, service, changes } = await setup();
  await expect(service.addKeys({ provider: 'ollama', text: fakeKey(1) })).rejects.toThrow('Choose a provider');
  await expect(service.addKeys({ provider: 'openai', text: 42 })).rejects.toThrow('one per line');
  await expect(service.addKeys({ provider: 'openai', text: '\n  \n' })).rejects.toThrow('Paste one or more keys');
  await expect(service.addKeys({ provider: 'openai', text: 'has space\nhttps://example.test' })).rejects.toThrow('None of those lines');
  await expect(service.addKeys({ provider: 'custom', text: fakeKey(1) })).rejects.toThrow('API address');
  expect(secrets.size).toBe(0);
  const first = await service.addKeys({ provider: 'openai', text: [fakeKey(1), fakeKey(1), 'bad line'].join('\r\n'), label: '  Team  ' });
  expect(first).toEqual({ added: 1, duplicates: 0, rejected: 1 });
  const second = await service.addKeys({ provider: 'openai', text: [fakeKey(1), fakeKey(2)].join('\n') });
  expect(second).toEqual({ added: 1, duplicates: 1, rejected: 0 });
  expect(changes).toHaveBeenCalled();
  const keys = service.snapshot().keys;
  expect(keys.map(key => key.label)).toEqual(['Team 1', expect.stringMatching(/ 2$/)]);
  expect(secrets.size).toBe(2);
  for (const file of await readdir(directory)) {
    const text = await readFile(join(directory, file), 'utf8').catch(() => '');
    expect(text).not.toContain(fakeKey(1));
    expect(text).not.toContain(fakeKey(2));
  }
});

it('caps the pool and names how many more keys fit', async () => {
  const { service } = await setup();
  await service.addKeys({ provider: 'anthropic', text: Array.from({ length: 48 }, (_, index) => fakeKey(index)).join('\n') });
  await expect(service.addKeys({ provider: 'anthropic', text: [100, 101, 102].map(fakeKey).join('\n') })).rejects.toThrow('2 more fit');
  expect(service.snapshot().keys).toHaveLength(48);
});

it('refuses malformed key ids and forgets the secret of a removed key', async () => {
  const { secrets, service } = await setup();
  await service.addKeys({ provider: 'google', text: fakeKey(7) });
  const [key] = service.snapshot().keys;
  for (const id of [undefined, '', '../x', 'a'.repeat(65), 5]) {
    await expect(service.updateKey(id, { enabled: false })).rejects.toThrow('no longer in the pool');
    await expect(service.removeKey(id)).rejects.toThrow('no longer in the pool');
  }
  await service.updateKey(key.id, { enabled: false, label: 'Renamed' });
  expect(service.snapshot().keys[0]).toMatchObject({ label: 'Renamed' });
  await service.removeKey(key.id);
  expect(service.snapshot().keys).toEqual([]);
  expect(secrets.size).toBe(0);
});

it('checks task input, task actions, concurrency and approvals', async () => {
  const { service } = await setup();
  await expect(service.createTask({ goal: 7, provider: 'openai', model: 'demo' })).rejects.toThrow('Describe the goal');
  await expect(service.createTask({ goal: 'Do it', provider: 'local', model: 'demo' })).rejects.toThrow('Choose a provider');
  for (const model of ['', '   ', 'm'.repeat(257), 3]) {
    await expect(service.createTask({ goal: 'Do it', provider: 'any', model })).rejects.toThrow('model name');
  }
  const task = await service.createTask({ goal: 'Summarise notes', provider: 'any', model: 'demo', autonomy: 'auto' });
  expect(task).toMatchObject({ autonomy: 'review', provider: 'any' });
  expect(() => service.control(3, 'pause')).toThrow('no longer in the fleet');
  expect(() => service.control(task.id, 'explode')).toThrow('Unknown task action');
  for (const value of ['2', Number.NaN, Number.POSITIVE_INFINITY]) expect(() => service.setConcurrency(value)).toThrow('how many tasks');
  service.setConcurrency(3);
  expect(() => service.approve(7, 'x', true)).toThrow('no longer in the fleet');
  expect(() => service.approve(task.id, 'x', true)).toThrow('Nothing is waiting');
  expect(() => service.answer(task.id, 'reply')).toThrow('waiting question');
  service.control(task.id, 'pause');
  expect(service.snapshot().tasks[0].status).toBe('paused');
  service.control(task.id, 'resume');
  service.control(task.id, 'stop');
  expect(service.snapshot().tasks[0].status).toBe('stopped');
  service.control(task.id, 'remove');
  await vi.waitFor(() => expect(service.snapshot().tasks).toEqual([]), { timeout: 5000 });
});
