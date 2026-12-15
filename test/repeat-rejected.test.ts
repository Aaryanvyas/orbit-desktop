import { expect, it } from 'vitest';
import type { ToolStep } from '../src/shared';
import { repeatsRejected } from '../src/main/tools';

const step = (status: ToolStep['status'], params: ToolStep['params'], turn = 't1', name: ToolStep['name'] = 'run_command'): ToolStep =>
  ({ id: status + turn, name, params, status, turn });

it('spots a request the owner already rejected since their last message', () => {
  const steps = [step('rejected', { command: 'npm test', path: '.' })];
  expect(repeatsRejected(steps, { name: 'run_command', params: { path: '.', command: 'npm test' }, turn: 't1' })).toBe(true);
});

it('allows a changed request, a new message, another tool or an approved step', () => {
  const steps = [step('rejected', { command: 'npm test' }), step('approved', { path: 'a.ts' }, 't1', 'read_file')];
  expect(repeatsRejected(steps, { name: 'run_command', params: { command: 'npm run lint' }, turn: 't1' })).toBe(false);
  expect(repeatsRejected(steps, { name: 'run_command', params: { command: 'npm test' }, turn: 't2' })).toBe(false);
  expect(repeatsRejected(steps, { name: 'read_file', params: { command: 'npm test' }, turn: 't1' })).toBe(false);
  expect(repeatsRejected(steps, { name: 'read_file', params: { path: 'a.ts' }, turn: 't1' })).toBe(false);
  expect(repeatsRejected(undefined, { name: 'run_command', params: { command: 'npm test' }, turn: 't1' })).toBe(false);
});
