import { execFile, spawn } from 'node:child_process';
import { afterEach, expect, it, vi } from 'vitest';
import { driveDemo } from '../src/main/drive/demo';

vi.mock('node:child_process', () => ({ execFile: vi.fn(), spawn: vi.fn() }));
afterEach(() => vi.restoreAllMocks());

it('runs the real planning and review rules on demo data without capture, keys or input', () => {
  const fetcher = vi.spyOn(globalThis, 'fetch');
  expect(driveDemo('navigation')).toEqual({
    example: 'navigation', window: 'Calculator', request: 'Click Plus', proposed: 'Plus', asks: false,
  });
  expect(driveDemo('change')).toEqual({
    example: 'change', window: 'Sample editor', request: 'Click Save', proposed: 'Save', asks: true,
  });
  expect(driveDemo('refused')).toEqual({
    example: 'refused', window: 'System prompt', request: 'Show this window', asks: false,
  });
  expect(fetcher).not.toHaveBeenCalled();
  expect(spawn).not.toHaveBeenCalled();
  expect(execFile).not.toHaveBeenCalled();
});

it('rejects everything except the three fixed examples', () => {
  for (const raw of [undefined, null, [], { example: 'navigation' }, 'calculator', 'changed']) {
    expect(() => driveDemo(raw)).toThrow('Choose a demo example.');
  }
});
