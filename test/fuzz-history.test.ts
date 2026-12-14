import { describe, expect, it } from 'vitest';
import { decodeHistory } from '../src/main/history-codec';
import { createRandom, deeplyNested } from './helpers/random';

const turn = (id: string, text: string, role = 'user') => ({ id, role, text, status: 'done' });
const validSave = (random: ReturnType<typeof createRandom>) => JSON.stringify({
  theme: 'dark',
  threads: Array.from({ length: 1 + random.int(3) }, (_, index) => ({
    id: 'chat-' + index, title: random.unicode(20) || 'Untitled', mode: 'chat', updated: random.int(1e9),
    messages: [turn('m' + index + 'a', random.unicode(40)), turn('m' + index + 'b', random.unicode(40), 'assistant')],
  })),
});

function decodesCleanly(raw: string) {
  const result = decodeHistory(raw);
  expect(Array.isArray(result.data.threads)).toBe(true);
  expect(Array.isArray(result.data.connections)).toBe(true);
  expect(typeof result.hadSavedData).toBe('boolean');
  return result;
}

describe('decodeHistory robustness', () => {
  it('never throws on random text', () => {
    const random = createRandom(0x4157);
    for (let round = 0; round < 300; round++) {
      const raw = round % 3 === 0 ? random.bytes(random.int(200)).toString('utf8') : random.unicode(200);
      const result = decodesCleanly(raw);
      expect(result.data.threads).toEqual([]);
    }
  });

  it('never throws on random JSON shapes, including wrong types for every field', () => {
    const random = createRandom(0x9e11);
    const keys = ['threads', 'connections', 'prompts', 'personas', 'projects', 'memory', 'theme', 'accent', 'fonts',
      'personal', 'continuity', 'quickAsk', 'zoom', 'sidebarWidth', 'canvasWidth', 'firstRun', 'activePersona', 'externalPolicy'];
    for (let round = 0; round < 300; round++) {
      const value: Record<string, unknown> = {};
      for (const key of keys) if (random.bool(0.4)) value[key] = random.json(3);
      if (random.bool(0.3)) value.threads = Array.from({ length: random.int(4) }, () => random.json(3));
      decodesCleanly(JSON.stringify(value));
    }
  });

  it('survives truncated and byte-flipped copies of a valid save', () => {
    const random = createRandom(0x51de);
    for (let round = 0; round < 300; round++) {
      const valid = Buffer.from(validSave(random), 'utf8');
      const broken = round % 2 ? random.truncate(valid) : random.mutate(valid);
      decodesCleanly(broken.toString('utf8'));
    }
  });

  it('copes with deep nesting and large strings without hanging', () => {
    decodesCleanly(JSON.stringify({ threads: [deeplyNested(2000)], personal: deeplyNested(2000) }));
    decodesCleanly('['.repeat(5000) + ']'.repeat(5000));
    decodesCleanly(JSON.stringify({ theme: 'x'.repeat(200_000), threads: [] }));
  });

  it('keeps valid saves valid across a second decode', () => {
    const random = createRandom(0x7a11);
    for (let round = 0; round < 60; round++) {
      const first = decodesCleanly(validSave(random));
      expect(first.problem?.skippedChats ?? 0).toBe(0);
      const second = decodesCleanly(JSON.stringify(first.data));
      expect(second.problem?.skippedChats ?? 0).toBe(0);
      expect(second.data.threads.map(thread => [thread.id, thread.title, thread.messages.map(m => m.text)]))
        .toEqual(first.data.threads.map(thread => [thread.id, thread.title, thread.messages.map(m => m.text)]));
    }
  });
});
