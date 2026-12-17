import { expect, it } from 'vitest';
import { GoalEdits } from '../src/main/fleet/goal-edits';

const task = { id: 'task', group: { id: 'plan', number: 2, total: 3, scope: 'docs', commit: 'copy', source: 'project' } };
const change = { path: 'index.md', before: 'First', after: 'Second' };

it('records one immutable review per completed copy edit and only metadata for polling', () => {
  const edits = new GoalEdits();
  edits.begin('plan');
  edits.record(task, change);
  edits.record(task, { ...change, before: 'Second', after: 'Third' });
  const [first, second] = edits.list();
  expect(first).toEqual({ id: expect.any(String), taskId: task.id, path: 'docs/index.md', preview: true, created: false });
  expect(second.id).not.toEqual(first.id);
  first.path = 'substituted.md';
  edits.preview(first.id).after = 'changed';
  expect(edits.preview(first.id)).toEqual({ path: 'docs/index.md', before: 'First', after: 'Second' });
  expect(edits.preview(second.id).after).toBe('Third');
  expect(() => edits.preview('docs/index.md')).toThrow(/unavailable/);
  expect(() => edits.preview({ id: second.id })).toThrow(/unavailable/);
});

it('never resurrects a preview on a late edit, replaced plan, task removal or shutdown', () => {
  const edits = new GoalEdits();
  edits.begin('plan');
  edits.record(task, change);
  edits.record({ ...task, id: 'other' }, { ...change, before: null });
  const [first, second] = edits.list();
  edits.forget(task.id);
  edits.record(task, change);
  expect(edits.list()).toEqual([second]);
  expect(() => edits.preview(first.id)).toThrow(/unavailable/);
  expect(edits.preview(second.id).before).toBeNull();
  edits.begin('later');
  edits.record(task, change);
  edits.record({ id: 'ordinary' }, change);
  expect(edits.list()).toEqual([]);
  expect(() => edits.preview(second.id)).toThrow(/unavailable/);
  edits.clear();
  edits.record(task, change);
  expect(edits.list()).toEqual([]);
});

it('caps snapshots in UTF-8 bytes per edit and per plan without truncating the approval', () => {
  const edits = new GoalEdits();
  edits.begin('plan');
  edits.record(task, { ...change, after: 'First' });
  expect(edits.list()).toEqual([]);
  for (const after of ['Text\u202e', 'abc\u0000def', 'a\u0085b', 'lost\ud800', '語'.repeat(22_000)]) edits.record(task, { ...change, after });
  edits.record(task, { ...change, path: 'x\u202e.md' });
  for (let i = 0; i < 9; i++) edits.record(task, { ...change, before: null, after: 'x'.repeat(64 * 1024) });
  const rows = edits.list();
  expect(rows.filter(item => item.preview)).toHaveLength(8);
  expect(rows.at(-1)?.preview).toBe(false);
  for (const item of rows.filter(row => !row.preview)) expect(() => edits.preview(item.id)).toThrow(/unavailable/);
});
