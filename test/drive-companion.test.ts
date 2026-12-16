import { expect, it, vi } from 'vitest';
import { companionText, type DriveView } from '../src/drive-types';
import { fastAction } from '../src/main/drive/fast';
import { plan, type Action } from '../src/main/drive/planner';
import type { Reading } from '../src/main/drive/screen';
import { DriveSession, streamedStep } from '../src/main/drive/session';

const local = { kind: 'ollama' as const, id: 'test', name: 'Test', model: 'fixture', url: '' };
const control = (id: number, kind: string, label: string, extra = {}) =>
  ({ id, kind, label, focused: false, x: 0, y: 0, width: 10, height: 10, ...extra }) as Reading['controls'][number];
const explorer: Reading = { app: 'File Explorer', exe: 'explorer.exe', controls: [
  control(1, 'button', 'Back'), control(2, 'tree item', 'Downloads'), control(3, 'list item', 'Downloads'),
  control(4, 'tab', 'Home'), control(5, 'text field', 'Search', { focused: true }), control(6, 'button', 'button', { hidden: true }),
  control(7, 'document', 'Document'), control(8, 'link', 'Learn more'),
] };

it('turns a request that names one visible control into a step without asking a model', () => {
  expect(fastAction('Click Back', explorer, [])).toEqual({ op: 'click', id: 1 });
  expect(fastAction('go back', explorer, [])).toEqual({ op: 'click', id: 1 });
  expect(fastAction('open the Home tab', explorer, [])).toEqual({ op: 'click', id: 4 });
  expect(fastAction('click Learn more link.', explorer, [])).toEqual({ op: 'click', id: 8 });
  expect(fastAction('select Downloads folder', explorer, [])).toBeUndefined();
  expect(fastAction('type "budget 2026"', explorer, [])).toEqual({ op: 'type', id: 5, text: 'budget 2026' });
  expect(fastAction('scroll down', explorer, [])).toEqual({ op: 'scroll', id: 5, ticks: -3 });
  expect(fastAction('scroll up 9', { ...explorer, controls: explorer.controls.filter(item => item.id !== 5) }, []))
    .toEqual({ op: 'scroll', id: 7, ticks: 5 });
  expect(fastAction('click Back', explorer, [{ op: 'click', id: 1 }])).toEqual({ op: 'done' });
});

it('leaves anything unclear to the planner', () => {
  for (const goal of ['click Downloads', 'click button', 'click Search', 'click Forward', 'open Downloads and then Home',
    'type budget', 'type "a\\nb"', 'press Enter', 'scroll sideways'])
    expect(fastAction(goal, explorer, []), goal).toBeUndefined();
});

it('skips the provider for a fast command and still goes through the planner checks', async () => {
  const readKey = vi.fn();
  const none = { ...local, model: '' };
  expect(await plan(none, readKey, 'click Back', explorer, [], new AbortController().signal)).toEqual({ op: 'click', id: 1 });
  expect(readKey).not.toHaveBeenCalled();
  await expect(plan(none, readKey, 'click Forward', explorer, [], new AbortController().signal)).rejects.toThrow();
});

it('words the companion from the view and shows only allowed step text while the model writes', () => {
  const view: DriveView = { state: 'confirm', app: 'Chrome', preview: false, next: 'Downloads · click 2', steps: [], message: '' };
  expect(companionText(view)).toMatchObject({ title: 'Driving Chrome', heading: 'Press F8 to allow this step', working: true });
  expect(companionText({ ...view, state: 'finished', preview: true, message: 'Dry-run · x' }))
    .toMatchObject({ title: 'Previewing Chrome', next: 'Dry-run · x', hint: '', working: false });
  expect(streamedStep('click 4')).toBe('click 4');
  expect(streamedStep('type 12 "hello"\nmore')).toBe('type 12 "hello"');
  expect(streamedStep('Sure! The user wants')).toBe('Choosing the next step');
});

it('tells the companion each stage of a run without screen text', async () => {
  const port = { close: vi.fn(), point: vi.fn(), execute: vi.fn(), read: vi.fn().mockResolvedValue(explorer) };
  const next = vi.fn(async (_c: unknown, _k: unknown, _g: unknown, _r: unknown, completed: readonly Action[], _s: unknown,
    progress: (text: string) => void) => { progress('click'); progress('click 1'); return completed.length ? { op: 'done' } : { op: 'click', id: 1 }; });
  const views: DriveView[] = [];
  const session = new DriveSession(vi.fn(() => port), next as never, undefined, view => views.push(structuredClone(view)));
  expect(await session.runForTask({ mode: 'drive', goal: 'Click Back', vision: false }, local, vi.fn(), vi.fn()))
    .toBe('Finished in File Explorer after 1 steps: Back · click 1.');
  expect(views.map(view => view.state)).toEqual(['reading', 'planning', 'planning', 'planning', 'confirm',
    'reading', 'planning', 'planning', 'planning', 'finished']);
  expect(views[3].next).toBe('click 1');
  expect(views[4]).toMatchObject({ app: 'File Explorer', next: 'Back · click 1' });
  expect(views.at(-1)).toMatchObject({ steps: ['Back · click 1'], message: expect.stringContaining('Finished') });
  expect(JSON.stringify(views)).not.toContain('Learn more');
});
