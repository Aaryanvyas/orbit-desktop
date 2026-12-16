import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { expect, it, vi } from 'vitest';
import { runShellCommand } from '../src/main/shell';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));

// A process with pipes but no operating-system handle. No command is launched.
function fixture(onOutput: (chunk: string) => void) {
  const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
  vi.mocked(spawn).mockReturnValueOnce(child as unknown as ChildProcess);
  const controller = new AbortController();
  const result = runShellCommand('.', 'fixture', controller.signal, onOutput);
  return { child, controller, result };
}

it('keeps the first stop reason and ignores late output', async () => {
  const emit = vi.fn();
  const { child, controller, result } = fixture(emit);
  child.stdout.write('before');
  controller.abort();
  child.stderr.emit('error', new Error('closed'));
  child.stdout.write('after');
  child.emit('close', 0);
  expect(await result).toMatchObject({ state: 'stopped', output: 'before' });
  expect(emit).toHaveBeenCalledOnce();
});

it.each(['reader', 'display'])('handles a disconnected %s as a failed command', async kind => {
  const { child, result } = fixture(() => { throw new Error('display closed'); });
  if (kind === 'reader') child.stdout.emit('error', new Error('reader closed'));
  else child.stdout.write('line');
  child.emit('close', 0);
  expect((await result).state).toBe('failed');
});
