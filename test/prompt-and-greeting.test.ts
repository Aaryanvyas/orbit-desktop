import { describe, expect, it } from 'vitest';
import type { Attachment } from '../src/shared';
import { defaultReplyStyle, systemPrompt } from '../src/main/system-prompt';
import { greeting, horizonPosition } from '../src/ui/horizon';

const at = (hour: number, minute = 0) => new Date(2026, 0, 15, hour, minute);

describe('systemPrompt', () => {
  it('is only the reply style when nothing else is given', () => {
    expect(systemPrompt({})).toBe(defaultReplyStyle);
  });

  it('skips empty parts and keeps the order of the rest', () => {
    const prompt = systemPrompt({
      persona: 'PERSONA', personal: { name: 'N', about: '', reply: 'REPLY' }, instructions: 'INSTRUCTIONS',
      thread: 'THREAD', useMemory: true, memory: [],
    });
    expect(prompt).toBe([defaultReplyStyle, 'PERSONA', 'REPLY', 'INSTRUCTIONS', 'THREAD'].join('\n\n'));
    expect(prompt).not.toContain('Memory:');
  });

  it('lists memory only when it is on and the chat is saved', () => {
    const memory = [{ id: '1', text: 'first', created: 0 }, { id: '2', text: 'second', created: 0 }];
    expect(systemPrompt({ memory, useMemory: true })).toContain('Memory:\n- first\n- second');
    expect(systemPrompt({ memory })).not.toContain('Memory:');
    expect(systemPrompt({ memory, useMemory: true, temporary: true })).not.toContain('Memory:');
  });

  it('wraps files with an escaped name and their page count', () => {
    const file = { name: 'a "b" <c> & d.pdf', pages: 3 } as Attachment;
    const prompt = systemPrompt({ files: [{ file, text: 'body' }, { file: { name: 'n.txt' } as Attachment, text: 'two' }] });
    expect(prompt).toContain('<file name="a &quot;b&quot; &lt;c&gt; &amp; d.pdf" pages="3">\nbody\n</file>\n\n<file name="n.txt">\ntwo\n</file>');
  });
});

describe('horizonPosition', () => {
  it('starts the sun at 6:00 and the moon at 18:00 on the left edge', () => {
    const sunrise = horizonPosition(at(6));
    expect(sunrise.moon).toBe(false);
    expect(sunrise.x).toBeCloseTo(4);
    expect(sunrise.y).toBeCloseTo(65);
    const evening = horizonPosition(at(18));
    expect(evening.moon).toBe(true);
    expect(evening.x).toBeCloseTo(4);
  });

  it('switches between sun and moon at the minute boundaries', () => {
    expect(horizonPosition(at(5, 59)).moon).toBe(true);
    expect(horizonPosition(at(6, 0)).moon).toBe(false);
    expect(horizonPosition(at(17, 59)).moon).toBe(false);
    expect(horizonPosition(at(18, 0)).moon).toBe(true);
  });

  it('puts noon and midnight at the top centre and stays inside the drawing', () => {
    for (const hour of [0, 12]) {
      const point = horizonPosition(at(hour));
      expect(point.x).toBeCloseTo(160);
      expect(point.y).toBeCloseTo(4);
    }
    for (let minute = 0; minute < 1440; minute += 17) {
      const point = horizonPosition(at(Math.floor(minute / 60), minute % 60));
      expect(point.x).toBeGreaterThanOrEqual(4 - 1e-9);
      expect(point.x).toBeLessThanOrEqual(316 + 1e-9);
      expect(point.y).toBeGreaterThanOrEqual(4 - 1e-9);
      expect(point.y).toBeLessThanOrEqual(65 + 1e-9);
    }
  });
});

describe('greeting', () => {
  it('changes at the hour boundaries', () => {
    expect(greeting(at(4, 59))).toBe('Welcome to Orbit');
    expect(greeting(at(5))).toBe('Good morning');
    expect(greeting(at(11, 59))).toBe('Good morning');
    expect(greeting(at(12))).toBe('Good afternoon');
    expect(greeting(at(17, 59))).toBe('Good afternoon');
    expect(greeting(at(18))).toBe('Good evening');
    expect(greeting(at(22, 59))).toBe('Good evening');
    expect(greeting(at(23))).toBe('Welcome to Orbit');
  });

  it('uses only the first word of a name and ignores a blank one', () => {
    expect(greeting(at(9), '  Orbit   Demo ')).toBe('Good morning, Orbit');
    expect(greeting(at(9), '   ')).toBe('Good morning');
    expect(greeting(at(9), '')).toBe('Good morning');
    expect(greeting(at(9), 'Orbit\tDemo')).toBe('Good morning, Orbit');
  });
});
