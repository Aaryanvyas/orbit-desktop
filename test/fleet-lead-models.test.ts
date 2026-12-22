import { expect, it, vi } from 'vitest';
import type { FleetTask } from '../src/fleet-types';
import { leadModelName, leadFacts, leadModelProblem, modelFamily, readSavedPicks, reviewerFor, strongerModel } from '../src/main/fleet/lead-models';
import { fleetToolNames } from '../src/main/fleet/steps';

vi.mock('electron', () => ({ safeStorage: {} }));

const openai = (model: string, output?: number) => ({ provider: 'openai' as const, model, ...(output === undefined ? {} : { price: { input: 1, output } }) });
const router = (model: string) => ({ provider: 'openrouter' as const, model });

it('says which provider is meant when two serve the same model', () => {
  const list = [openai('gpt-5-mini'), { ...router('gpt-5-mini'), effort: 'low' as const }, router('other')];
  expect(list.map(item => leadModelName(item, list))).toEqual(['gpt-5-mini on OpenAI', 'gpt-5-mini (low) on OpenRouter', 'other']);
  expect(leadModelName(list[0])).toBe('gpt-5-mini');
});

it('knows a model’s maker whichever provider serves it', () => {
  for (const [model, family] of [['anthropic/claude-sonnet-5-5', 'anthropic'], ['google/gemma-3-12b', 'google'], ['openai/o3-mini', 'openai'], ['openai/gpt-oss-20b', 'openai'],
    ['mistralai/devstral-small', 'mistral'], ['newlab/thing-1', 'newlab']]) expect(modelFamily(router(model)), model).toBe(family);
  expect(modelFamily({ provider: 'anthropic', model: 'claude-opus-5-5' })).toBe(modelFamily(router('anthropic/claude-sonnet-5-5')));
});

it('never lets a model check its own family when another is allowed', () => {
  const claude = { provider: 'anthropic' as const, model: 'claude-sonnet-5-5', price: { input: 2, output: 10 } };
  expect(reviewerFor(openai('gpt-5'), [claude], claude)).toEqual(openai('gpt-5'));
  expect(reviewerFor(openai('gpt-5'), [openai('gpt-5-mini', 2), claude], openai('gpt-5-mini'))).toEqual(claude);
  expect(reviewerFor(openai('gpt-5'), [openai('gpt-5-mini')], openai('gpt-5-mini'))).toBeUndefined();
});

it('raises to the closest stronger model and never to one with no known price', () => {
  const models = [openai('a', 10), openai('b', 2), { provider: 'lmstudio' as const, model: 'c' }, openai('d'), openai('e', 40)];
  expect([2, 1, 0, 4, 3].map(index => strongerModel(models, index))).toEqual([1, 0, 4, undefined, undefined]);
  expect(strongerModel([{ ...openai('a', 2), effort: 'low' }, { ...openai('a', 2), effort: 'high' }, openai('b', 2)], 0)).toBe(1);
});

it('filters out models that lack what a worker needs', () => {
  expect(leadModelProblem(router('x/chat'), {})).toBeUndefined();
  expect(leadModelProblem(router('x/chat'), { tools: true, context: 128_000 })).toBeUndefined();
  expect(leadModelProblem(router('x/chat'), { tools: false })).toMatch(/tools/);
  expect(leadModelProblem(router('x/chat'), { context: 8_000 })).toMatch(/enough text/);
});

it('reads OpenRouter’s public list once, without a key, and treats a failure as unknown', async () => {
  const fetcher = vi.fn(async () => Response.json({ data: [{ id: 'x/chat', context_length: 64_000, supported_parameters: ['tools'], pricing: { prompt: '0.0000003', completion: '0.0000012' } }] }));
  const facts = leadFacts(fetcher as unknown as typeof fetch);
  expect(await facts(router('x/chat'))).toEqual({ price: { input: .3, output: 1.2 }, tools: true, context: 64_000 });
  expect(await facts(router('x/other'))).toEqual({});
  expect(await facts(openai('gpt-5-mini'))).toEqual({ price: { input: .25, output: 2 } });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(fetcher.mock.calls[0])).not.toMatch(/authorization|x\/chat/i);
  expect(await leadFacts(async () => { throw new Error('offline'); })(router('x/chat'))).toEqual({});
});

it('keeps good saved choices when one is damaged', () => {
  const good = { provider: 'openai', model: 'gpt-5-mini', models: [{ provider: 'lmstudio', model: 'a' }], preset: 'best' };
  expect(readSavedPicks({ a: good, b: { ...good, preset: 'odd' }, c: null, d: { ...good, provider: 'custom' } })).toEqual({ a: good });
  expect(readSavedPicks([])).toEqual({});
});

it('gives a scout no tool that can change a file', () => {
  const group = { id: 'g', number: 1, total: 2, scope: 'src', source: '', commit: '', lead: true } as FleetTask['group'];
  expect(fleetToolNames({ workspace: 'w', group }, false)).toContain('write_file');
  expect(fleetToolNames({ workspace: 'w', group: { ...group!, readOnly: true } }, false)).toEqual(['list_files', 'read_file', 'search_files', 'ask_user', 'finish']);
});
