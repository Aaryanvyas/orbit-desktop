import { describe, expect, it } from 'vitest';
import { chatFileName } from '../src/chat-export';
import { friendlyError, statusMessage } from '../src/friendly-error';
import { createRandom } from './helpers/random';

type Random = ReturnType<typeof createRandom>;
const codes = ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', 'EACCES', 'ENOENT', 'EPERM', 'EADDRINUSE', 'UND_ERR_SOCKET', 'CERT_HAS_EXPIRED', 'EWHATEVER', ''];
const phrases = ['fetch failed', 'Failed to fetch', 'AbortError', 'timed out', 'insufficient_quota', 'rate limited', 'HTTP 503', 'status: 418',
  'Error: boom\n    at run (file.js:1:1)', '   at x', 'socket hang up', 'Too Many Requests'];

function errorValue(random: Random): unknown {
  const text = random.bool(0.4) ? random.pick(phrases) + random.unicode(20) : random.unicode(random.bool(0.1) ? 900 : 60);
  switch (random.int(10)) {
    case 0: return text;
    case 1: return random.pick([0, -1, 404, 429, 500, 599, 600, NaN, Infinity, 1.5, 1e21]);
    case 2: { const error = new Error(text); (error as Error & { code?: unknown }).code = random.pick(codes); return error; }
    case 3: return { status: random.pick([401, 402, 503, 999, '500', undefined]), message: random.bool() ? text : random.json(1) };
    case 4: { const error = new TypeError(text); error.cause = { code: random.pick(codes), cause: random.json(2) }; return error; }
    case 5: return random.json(3);
    case 6: return Object.create(null);
    case 7: return Symbol('x');
    case 8: { const loop: Record<string, unknown> = { message: text }; loop.cause = loop; return loop; }
    default: return new Error();
  }
}

function expectFriendly(message: string) {
  expect(typeof message).toBe('string');
  expect(message.trim().length).toBeGreaterThan(0);
  expect(message).not.toMatch(/\n\s+at\s/);
  expect(message).not.toMatch(/^\s*at\s/);
}

describe('friendlyError robustness', () => {
  it('never throws and always returns a non-empty message without a stack trace', () => {
    const random = createRandom(0xe440);
    for (let round = 0; round < 600; round++) {
      const value = errorValue(random);
      const name = random.pick([undefined, 'the model server', 'Ollama', random.unicode(10) || 'x']);
      const result = friendlyError(value, name);
      expectFriendly(result.message);
      if (result.detail !== undefined) expect(typeof result.detail).toBe('string');
    }
  });

  it('writes a readable message for any HTTP status number', () => {
    const random = createRandom(0xe441);
    for (let round = 0; round < 200; round++) expectFriendly(statusMessage(random.int(1000), random.bool() ? undefined : 'The server'));
  });
});

describe('chat export file names robustness', () => {
  const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

  it('always produces a Windows-safe Markdown file name', () => {
    const random = createRandom(0xf11e);
    const nasty = ['CON', 'con.txt', 'Nul', 'LPT1', 'com9.', 'a/b\\c', 'what?*', '  . . ', '...', '"quoted"', '<tag>', 'pipe|name', 'line\nbreak', 'tab\there', '\u0000\u001f\u007f'];
    for (let round = 0; round < 500; round++) {
      const title = random.bool(0.3) ? random.pick(nasty) + random.pick(['', ' ', '.', random.unicode(5)]) : random.unicode(random.bool(0.1) ? 300 : 40);
      const name = chatFileName(title);
      expect(name.endsWith('.md')).toBe(true);
      const base = name.slice(0, -3);
      expect(base.length).toBeGreaterThan(0);
      expect(base.length).toBeLessThanOrEqual(92);
      expect(name).not.toMatch(/[<>:"/\\|?*\p{Cc}]/u);
      expect(base).not.toMatch(/[ .]$/);
      expect(base).not.toMatch(/^\s/);
      expect(reserved.test(base)).toBe(false);
      expect(chatFileName(base)).toBe(name);
    }
  });
});
