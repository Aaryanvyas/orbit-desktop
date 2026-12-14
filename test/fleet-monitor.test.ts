import { describe, expect, it } from 'vitest';
import { assess, extractCheckpoint, goalKeywords, nudgeFor, parseStatus, relevance, similarity } from '../src/main/fleet/monitor';

const goal = 'Audit the billing service for retry bugs and write the findings to a markdown report';
const onTopic = 'Checked the billing service retry loop. The retry bugs are in payment capture; findings noted for the markdown report.';
const offTopic = 'Here is a recipe for lemon cake with a light glaze and a pinch of sea salt, plus notes on baking tins and oven timing.';

describe('goal relevance', () => {
  it('extracts distinctive goal keywords and drops filler', () => {
    const keywords = goalKeywords('Please audit the billing service for the retry bugs');
    expect(keywords).toContain('billing');
    expect(keywords).toContain('retry');
    expect(keywords).not.toContain('please');
  });

  it('scores on-topic replies above off-topic ones', () => {
    expect(relevance(goal, onTopic)).toBeGreaterThan(0.3);
    expect(relevance(goal, offTopic)).toBeLessThan(0.12);
  });

  it('measures repetition with word-set similarity', () => {
    expect(similarity(onTopic, onTopic)).toBe(1);
    expect(similarity(onTopic, offTopic)).toBeLessThan(0.3);
  });
});

describe('status and checkpoint parsing', () => {
  it('reads the last STATUS line, tolerating markdown emphasis', () => {
    expect(parseStatus('work\nSTATUS: CONTINUE')).toBe('continue');
    expect(parseStatus('work\n**STATUS: DONE**')).toBe('done');
    expect(parseStatus('STATUS: CONTINUE\nlater text\nstatus: done')).toBe('done');
    expect(parseStatus('no status here')).toBeUndefined();
  });

  it('recognizes only a final uppercase inline marker and leaves it out of checkpoints', () => {
    expect(parseStatus('First step. STATUS: CONTINUE')).toBe('continue');
    expect(parseStatus('STATUS: CONTINUE\nFinished. **STATUS: DONE**\n')).toBe('done');
    expect(parseStatus('Current status: done')).toBeUndefined();
    expect(parseStatus('Print STATUS: DONE when finished.')).toBeUndefined();
    expect(extractCheckpoint('CHECKPOINT: Total 43. STATUS: CONTINUE')).toBe('Total 43.');
  });

  it('pulls the latest checkpoint section and leaves out the status line', () => {
    const text = 'Did a step.\nCHECKPOINT:\nDone: parsed logs.\nRemaining: write report.\nSTATUS: CONTINUE';
    expect(extractCheckpoint(text)).toBe('Done: parsed logs.\nRemaining: write report.');
    expect(extractCheckpoint('nothing to save')).toBeUndefined();
  });
});

describe('assess', () => {
  const base = { goal, running: false, now: 10_000, lastActivity: 10_000, stallMs: 60_000 };

  it('flags a running task that has been silent past the stall window', () => {
    const result = assess({ ...base, running: true, lastActivity: 0, now: 90_000, turns: [] });
    expect(result.health).toBe('stalled');
    expect(result.note).toMatch(/90 seconds/);
  });

  it('does not flag a task that is only waiting between turns', () => {
    expect(assess({ ...base, running: false, lastActivity: 0, now: 900_000, turns: [] }).health).toBe('healthy');
  });

  it('finishes when the last reply says DONE', () => {
    const turns = [{ status: 'done' as const, text: `${onTopic}\nSTATUS: DONE` }];
    expect(assess({ ...base, turns }).health).toBe('finished');
  });

  it('detects three near-identical replies as a loop', () => {
    const repeated = `${onTopic} Still checking the same retry loop in payment capture and writing nothing new yet for the report.`;
    const turns = [repeated, repeated, repeated].map(text => ({ status: 'done' as const, text }));
    expect(assess({ ...base, turns }).health).toBe('looping');
  });

  it('detects two long off-topic replies as drift', () => {
    const drift = `${offTopic} ${offTopic}`;
    const turns = [drift, drift].map(text => ({ status: 'done' as const, text }));
    expect(assess({ ...base, turns }).health).toBe('drifting');
  });

  it('stays healthy while replies stay on the goal', () => {
    const turns = [onTopic, `${onTopic} Next: check the refund path too.`].map(text => ({ status: 'done' as const, text }));
    expect(assess({ ...base, turns }).health).toBe('healthy');
  });

  it('ignores short replies when judging drift', () => {
    const turns = [offTopic.slice(0, 60), offTopic.slice(0, 60)].map(text => ({ status: 'done' as const, text }));
    expect(assess({ ...base, turns }).health).toBe('healthy');
  });

  it('suggests a matching nudge for each health state', () => {
    expect(nudgeFor('looping', true)).toMatch(/repeated/);
    expect(nudgeFor('drifting', true)).toMatch(/drifted/);
    expect(nudgeFor('stalled', true)).toMatch(/checkpoint/);
    expect(nudgeFor('healthy', false)).toMatch(/STATUS/);
    expect(nudgeFor('healthy', true)).toMatch(/next concrete step/);
  });
});
