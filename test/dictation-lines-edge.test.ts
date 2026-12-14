import { Buffer } from 'node:buffer';
import { expect, it } from 'vitest';
import { SpeechLines, parseSpeechLine, speechCommand } from '../src/main/dictation';

const line = (value: unknown) => Buffer.from(JSON.stringify(value));

it('enforces probe count and level bounds exactly', () => {
  expect(parseSpeechLine(line({ type: 'probe', culture: 'en-US', count: 0 }))).toEqual({ type: 'probe', count: 0, culture: 'en-US' });
  expect(parseSpeechLine(line({ type: 'probe', culture: 'en-US', count: 1000 }))).toEqual({ type: 'probe', count: 1000, culture: 'en-US' });
  for (const count of [-1, 1001, 1.5, '3', Number.MAX_SAFE_INTEGER + 2]) {
    expect(parseSpeechLine(line({ type: 'probe', culture: 'en-US', count }))).toBeUndefined();
  }
  expect(parseSpeechLine(line({ type: 'level', value: 0 }))).toEqual({ type: 'level', value: 0 });
  expect(parseSpeechLine(line({ type: 'level', value: 100 }))).toEqual({ type: 'level', value: 100 });
  for (const value of [-1, 101, 50.5, null]) expect(parseSpeechLine(line({ type: 'level', value }))).toBeUndefined();
});

it('limits culture names to short alphanumeric tags', () => {
  expect(parseSpeechLine(line({ type: 'ready', culture: '' }))).toEqual({ type: 'ready', culture: '' });
  expect(parseSpeechLine(line({ type: 'ready', culture: 'a'.repeat(40) }))).toEqual({ type: 'ready', culture: 'a'.repeat(40) });
  for (const culture of ['a'.repeat(41), 'en_US', 'en US', '../x', 7]) {
    expect(parseSpeechLine(line({ type: 'ready', culture }))).toBeUndefined();
  }
});

it('ignores unknown types, unknown error codes, non-objects and arrays', () => {
  for (const value of [null, 3, 'done', [], { type: 'other' }, { type: 'error', code: 'boom' }, { type: 'final' }, { type: 'partial', text: 4 }]) {
    expect(parseSpeechLine(line(value))).toBeUndefined();
  }
  expect(parseSpeechLine(line({ type: 'error', code: 'no_microphone' }))).toEqual({ type: 'error', code: 'no_microphone' });
  expect(parseSpeechLine(line({ type: 'final', text: '' }))).toEqual({ type: 'final', text: '' });
  expect(parseSpeechLine(Buffer.from('{"type":"done"'))).toBeUndefined();
});

it('accepts a line of exactly 8192 bytes and refuses one byte more', () => {
  const base = JSON.stringify({ type: 'final', text: '' });
  const fill = (size: number) => Buffer.from(JSON.stringify({ type: 'final', text: 'x'.repeat(size - base.length) }));
  expect(fill(8192)).toHaveLength(8192);
  expect(parseSpeechLine(fill(8192))?.type).toBe('final');
  expect(parseSpeechLine(fill(8193))).toBeUndefined();
});

it('splits several events from one chunk, tolerates CRLF and empty lines, and keeps a trailing partial', () => {
  const events: unknown[] = [];
  const lines = new SpeechLines();
  lines.push(Buffer.from('{"type":"done"}\r\n\n{"type":"level","value":5}\n{"type":"par'), event => events.push(event));
  expect(events).toEqual([{ type: 'done' }, { type: 'level', value: 5 }]);
  lines.push(Buffer.from('tial","text":"hi"}\n'), event => events.push(event));
  expect(events.at(-1)).toEqual({ type: 'partial', text: 'hi' });
});

it('recovers after discarding an oversize line split across many chunks', () => {
  const events: unknown[] = [];
  const lines = new SpeechLines();
  for (let index = 0; index < 5; index++) lines.push(Buffer.alloc(3000, 0x61), event => events.push(event));
  lines.push(Buffer.from('\n{"type":"done"}\n'), event => events.push(event));
  expect(events).toEqual([{ type: 'done' }]);
});

it('builds the PowerShell path from the given system root', () => {
  const command = speechCommand('D:\\Win');
  expect(command.exe).toBe('D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  expect(command.args).toEqual(['-NoProfile', '-NonInteractive', '-Command', '-']);
  expect(command.hide).toBe(true);
});
