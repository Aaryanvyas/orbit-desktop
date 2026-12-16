import { afterEach, expect, it, vi } from 'vitest';
import { guideTargets, parseGuide, planGuide } from '../src/main/drive/guide';
import type { Reading } from '../src/main/drive/screen';

const control = { kind: 'button' as const, x: 0, y: 0, width: 40, height: 40, focused: false };
const reading: Reading = { app: 'Calculator', exe: 'calculator.exe', controls: [
  { ...control, id: 1, label: 'Plus' }, { ...control, id: 2, label: 'Equals' },
  { ...control, id: 3, label: 'Text field', kind: 'text field' }, { ...control, id: 4, label: 'Button', hidden: true },
  { ...control, id: 5, label: 'One' },
] };
const local = { kind: 'ollama' as const, id: 'fixture', name: 'Fixture', model: 'fixture', url: '' };

afterEach(() => vi.restoreAllMocks());

it('only uses up to three distinct visible controls and fixed shapes', () => {
  const marks = parseGuide('guide 2:arrow 1:ring 5:box\n', reading);
  expect(guideTargets(marks, reading).map(c => c.label)).toEqual(['Equals', 'Plus', 'One']);
  expect(parseGuide('done', reading)).toEqual([]);
  for (const proposal of ['guide', 'click 1', 'guide 1:box 2:ring 5:box 6:box', 'guide 1:box 1:arrow',
    'guide 3:box', 'guide 4:box', 'guide 8:ring', 'guide 1:narration', 'guide 1:box\nsecond line', 'guide 1:box 30,10'])
    expect(() => parseGuide(proposal, reading)).toThrow();
});

it('can point out a named control without a key or any provider request', async () => {
  const readKey = vi.fn();
  const fetcher = vi.spyOn(globalThis, 'fetch');
  expect(await planGuide(local, readKey, 'Click plus', reading, AbortSignal.timeout(1000))).toEqual([{ id: 1, shape: 'box' }]);
  expect(await planGuide(local, readKey, 'Scroll down', { ...reading, controls: [
    { ...reading.controls[0], focused: true },
  ] }, AbortSignal.timeout(1000))).toEqual([]);
  expect(readKey).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
});

it('treats the planning reply as a read-only mark, not an executable command or tool call', async () => {
  const key = vi.fn();
  const reply = (content: string) => new Response('data: ' + JSON.stringify({ choices: [{ delta: { content } }] })
    + '\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
  const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply('guide 1:arrow 2:ring'))
    .mockResolvedValueOnce(reply('click 1'));
  const plan = () => planGuide(local, key, 'Where is the arithmetic control?', reading, AbortSignal.timeout(1000));
  await expect(plan()).resolves.toEqual([{ id: 1, shape: 'arrow' }, { id: 2, shape: 'ring' }]);
  await expect(plan()).rejects.toThrow();
  const payload = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
  expect(payload).not.toHaveProperty('tools');
  expect(payload.messages[0].content).toContain('No text, coordinates, tools or input commands.');
});
