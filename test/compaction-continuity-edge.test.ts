import { describe, expect, it } from 'vitest';
import { activeSummary, compactionCut, contextTurns, estimateContext, estimateTokens, shouldCompact, summaryTurnId,
  transcriptForSummary, validSummary } from '../src/main/compaction';
import { continuityOptions, lastGoal, StallWatch, stripStatus } from '../src/main/continuity';
import { replaceExactlyOnce, textDigest } from '../src/main/journal';
import type { Message } from '../src/shared';

const turn = (id: string, role: Message['role'] = 'user', text = id): Message => ({ id, role, text });
const run = (count: number) => Array.from({ length: count }, (_, index) => turn('m' + index, index % 2 ? 'assistant' : 'user'));
const summary = (upTo: string, text = 'Earlier work') => ({ upTo, text, created: 1, replaced: 0 });

describe('compaction limits', () => {
  it('rounds token estimates up and counts empty text as zero', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('a')).toBe(1);
    expect(estimateTokens('x'.repeat(36))).toBe(10);
    expect(estimateContext('', [])).toBe(0);
    expect(estimateContext('', [{ text: '' }, { text: '' }])).toBe(8);
  });

  it('never compacts without both a count and a limit', () => {
    expect(shouldCompact(undefined, 100)).toBe(false);
    expect(shouldCompact(100, undefined)).toBe(false);
    expect(shouldCompact(0, 100)).toBe(false);
    expect(shouldCompact(79, 100)).toBe(false);
    expect(shouldCompact(80, 100)).toBe(true);
  });

  it('returns no cut when there are too few older turns to gain from', () => {
    expect(compactionCut(run(9))).toBeUndefined();
    expect(compactionCut(run(10))).toEqual({ from: 0, to: 4, upTo: 'm3' });
  });

  it('moves the cut back over a run of tool results', () => {
    const messages = [...run(6), turn('t1', 'tool'), turn('t2', 'tool'), ...run(6).map(item => ({ ...item, id: 'n' + item.id }))];
    // The plain cut would land inside the tool results, so the request that made them stays too.
    const cut = compactionCut(messages, undefined, 7);
    expect(cut).toEqual({ from: 0, to: 5, upTo: 'm4' });
    expect(messages.slice(cut!.to, cut!.to + 3).map(item => item.id)).toEqual(['m5', 't1', 't2']);
  });

  it('starts a further cut just after the earlier summary', () => {
    const messages = run(20);
    expect(compactionCut(messages, summary('m9'))).toEqual({ from: 10, to: 14, upTo: 'm13' });
    expect(compactionCut(messages, summary('m12'))).toBeUndefined();
  });

  it('drops tool results that would lead the turns after a summary', () => {
    const messages = [turn('a'), turn('b', 'assistant'), turn('t', 'tool'), turn('c'), turn('d', 'assistant')];
    const result = contextTurns(messages, summary('b', 'Did a and b'));
    expect(result.map(item => item.id)).toEqual([summaryTurnId, 'c', 'd']);
    expect(result[0].text).toMatch(/Did a and b$/);
  });

  it('sends every turn unchanged when the summary point is missing', () => {
    const messages = run(3);
    expect(contextTurns(messages, summary('elsewhere'))).toEqual(messages);
    expect(contextTurns(messages)).not.toBe(messages);
    expect(activeSummary(messages, summary('elsewhere'))).toBeUndefined();
    expect(activeSummary(messages, summary('m1'))).toEqual(summary('m1'));
  });

  it('keeps the newest part when the transcript is over its limit', () => {
    const messages = [turn('a', 'user', 'old '.repeat(50)), turn('b', 'assistant', 'NEWEST')];
    const text = transcriptForSummary(messages, summary('x', 'prior notes'), 60);
    expect(text.startsWith('[The oldest part is left out]\n')).toBe(true);
    expect(text.endsWith('Agent:\nNEWEST')).toBe(true);
    expect(text.length).toBe('[The oldest part is left out]\n'.length + 60);
  });

  it('leaves a tool result of exactly 3000 characters whole', () => {
    const exact = transcriptForSummary([turn('t', 'tool', 'z'.repeat(3000))]);
    expect(exact).toBe('Tool result:\n' + 'z'.repeat(3000));
    const longer = transcriptForSummary([turn('t', 'tool', 'z'.repeat(3001))]);
    expect(longer).toContain('[shortened]');
  });

  it.each([
    [{ ...summary('a'), text: '' }, false],
    [{ ...summary('a'), text: 'x'.repeat(20_000) }, true],
    [{ ...summary('a'), text: 'x'.repeat(20_001) }, false],
    [{ ...summary('a'.repeat(128)) }, true],
    [{ ...summary('a'.repeat(129)) }, false],
    [{ ...summary('a'), replaced: -1 }, false],
    [{ ...summary('a'), replaced: 1.5 }, false],
    [{ ...summary('a'), created: Number.NaN }, false],
    [null, false],
    ['summary', false],
  ])('validates a saved summary %#', (value, valid) => {
    expect(validSummary(value)).toBe(valid);
  });
});

describe('continuity edge cases', () => {
  it('strips bold, lower-case and indented status lines but keeps other mentions', () => {
    expect(stripStatus('Done.\n**STATUS: DONE**')).toBe('Done.');
    expect(stripStatus('Next.\n  status : continue - more to do')).toBe('Next.');
    expect(stripStatus('The STATUS: DONE line is explained here.')).toBe('The STATUS: DONE line is explained here.');
    expect(stripStatus('A\nSTATUS: PENDING')).toBe('A\nSTATUS: PENDING');
  });

  it('rejects continuity settings that are arrays or have the wrong types', () => {
    expect(continuityOptions([])).toBeUndefined();
    expect(continuityOptions({ autoContinue: 'true', stallSeconds: 90 })).toBeUndefined();
    expect(continuityOptions({ autoContinue: true, stallSeconds: 7 })).toBeUndefined();
    expect(continuityOptions(null)).toBeUndefined();
  });

  it('finds no goal when there is no user message', () => {
    expect(lastGoal([])).toBe('');
    expect(lastGoal([{ role: 'assistant', text: 'hi' }])).toBe('');
  });

  it('does not fire at exactly the limit, only after it', () => {
    let now = 0;
    const watch = new StallWatch(() => now, 100);
    now = 100;
    expect(watch.check()).toBe(false);
    now = 101;
    expect(watch.check()).toBe(true);
    expect(watch.check()).toBe(false);
    expect(watch.stalled).toBe(true);
  });

  it('restarts the clock when a pause ends', () => {
    let now = 0;
    const watch = new StallWatch(() => now, 10);
    watch.pause(true);
    now = 500;
    expect(watch.check()).toBe(false);
    watch.pause(false);
    now = 505;
    expect(watch.check()).toBe(false);
  });
});

describe('journal text helpers', () => {
  it('gives a fixed marker for a missing file and distinct digests for text', () => {
    expect(textDigest(null)).toBe('missing');
    expect(textDigest('')).toMatch(/^[a-f0-9]{64}$/);
    expect(textDigest('café')).not.toBe(textDigest('café'));
  });

  it('replaces unicode text exactly once and keeps the rest', () => {
    expect(replaceExactlyOnce('你好 \u{1F680} world', '\u{1F680}', 'rocket')).toBe('你好 rocket world');
    expect(replaceExactlyOnce('abc', 'abc', '')).toBe('');
    expect(() => replaceExactlyOnce('aXbXc', 'X', 'Y')).toThrow(/exactly once/);
    expect(() => replaceExactlyOnce('abc', 'z', 'Y')).toThrow(/exactly once/);
  });

  it('treats replacement patterns as literal text', () => {
    expect(replaceExactlyOnce('price: X', 'X', '$&$1')).toBe('price: $&$1');
  });
});
