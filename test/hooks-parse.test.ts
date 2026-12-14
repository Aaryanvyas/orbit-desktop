import { describe, expect, it } from 'vitest';
import { parseHooks } from '../src/main/hooks';

const parse = (value: unknown) => parseHooks(JSON.stringify(value));

describe('parseHooks', () => {
  it('reads both events with defaults for arguments and timeout', () => {
    expect(parse({
      PreToolUse: [{ command: 'node', args: ['check.js', '--fast'], timeout: 500 }],
      Stop: [{ command: 'node' }],
    })).toEqual([
      { event: 'PreToolUse', command: 'node', args: ['check.js', '--fast'], timeout: 500 },
      { event: 'Stop', command: 'node', args: [], timeout: 10000 },
    ]);
  });

  it('accepts an empty object and ignores unknown events', () => {
    expect(parse({})).toEqual([]);
    expect(parse({ PostToolUse: [{ command: 'node' }] })).toEqual([]);
    expect(parse({ Stop: [] })).toEqual([]);
  });

  it('refuses malformed JSON and values that are not an object', () => {
    expect(() => parseHooks('{')).toThrow();
    expect(() => parseHooks('null')).toThrow('Invalid hooks file.');
    expect(() => parseHooks('[]')).toThrow('Invalid hooks file.');
    expect(() => parseHooks('"text"')).toThrow('Invalid hooks file.');
  });

  it('allows eight hooks per event, not nine, and needs a list', () => {
    const hook = { command: 'node' };
    expect(parse({ Stop: Array(8).fill(hook) })).toHaveLength(8);
    expect(() => parse({ Stop: Array(9).fill(hook) })).toThrow('eight');
    expect(() => parse({ Stop: hook })).toThrow('eight');
  });

  it('checks the timeout range at its edges', () => {
    expect(parse({ Stop: [{ command: 'node', timeout: 100 }] })[0].timeout).toBe(100);
    expect(parse({ Stop: [{ command: 'node', timeout: 30000 }] })[0].timeout).toBe(30000);
    for (const timeout of [99, 30001, 1.5, '1000', null]) {
      expect(() => parse({ Stop: [{ command: 'node', timeout }] })).toThrow('timeouts');
    }
  });

  it('refuses empty or multi-line commands', () => {
    for (const command of ['', '   ', 'node\nrm', 'node\r', 'node\0', 5, undefined]) {
      expect(() => parse({ PreToolUse: [{ command }] })).toThrow('Check hook commands');
    }
    expect(() => parse({ PreToolUse: [null] })).toThrow('Check hook commands');
  });

  it('checks arguments', () => {
    expect(parse({ Stop: [{ command: 'node', args: Array(64).fill('a') }] })[0].args).toHaveLength(64);
    expect(() => parse({ Stop: [{ command: 'node', args: Array(65).fill('a') }] })).toThrow();
    expect(() => parse({ Stop: [{ command: 'node', args: 'check.js' }] })).toThrow();
    expect(() => parse({ Stop: [{ command: 'node', args: [1] }] })).toThrow();
    expect(() => parse({ Stop: [{ command: 'node', args: ['a\0b'] }] })).toThrow();
    // A newline inside one argument is passed as data, not a new command.
    expect(parse({ Stop: [{ command: 'node', args: ['a\nb'] }] })[0].args).toEqual(['a\nb']);
  });
});
