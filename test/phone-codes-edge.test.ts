import { describe, expect, it } from 'vitest';
import type { Message, Thread } from '../src/shared';
import {
  chatPrefix, decodeChatBackup, decodePersona, decodePrompts, encodeChatCode, encodePersona, encodePrompts,
  legacyPersonaPrefix, mergeChats, phoneHealth, promptPrefix, validatePersona, validatePrompt,
} from '../src/main/phone';

const pack = (prefix: string, value: unknown) => prefix + Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

describe('prompt share codes', () => {
  it('derives a title from the first non-blank line and strips control characters', () => {
    expect(validatePrompt({ text: '\n  First line here  \nsecond' })).toEqual({ title: 'First line here', text: 'First line here  \nsecond' });
    expect(validatePrompt({ title: 'A\u0007B', text: 'x' }).title).toBe('AB');
    expect(() => validatePrompt({ text: '   ' })).toThrow();
    expect(() => validatePrompt({ text: 'x'.repeat(4001) })).toThrow(/size limit/);
    expect(() => validatePrompt([])).toThrow(/damaged/);
  });

  it('finds the code inside surrounding text and removes duplicate prompts', () => {
    const code = encodePrompts([{ title: 'T', text: 'body' }, { title: 'T', text: 'body' }, { title: 'U', text: 'other' }]);
    expect(code.startsWith(promptPrefix)).toBe(true);
    expect(decodePrompts('Here you go: ' + code + ' enjoy')).toEqual([{ title: 'T', text: 'body' }, { title: 'U', text: 'other' }]);
  });

  it('caps encoded packs at twenty prompts and rejects empty or oversized packs', () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ title: 'P' + i, text: 'text ' + i }));
    expect(decodePrompts(encodePrompts(many))).toHaveLength(20);
    expect(() => decodePrompts(pack(promptPrefix, { prompts: [] }))).toThrow(/1 to 20/);
    expect(() => decodePrompts(pack(promptPrefix, { prompts: many }))).toThrow(/1 to 20/);
    expect(() => decodePrompts(pack(promptPrefix, { prompts: [{ text: 'no title' }] }))).toThrow(/title is missing/);
  });

  it('rejects missing, damaged and non-canonical codes', () => {
    expect(() => decodePrompts('nothing here')).toThrow(/No supported/);
    expect(() => decodePrompts(promptPrefix)).toThrow(/empty/);
    expect(() => decodePrompts(promptPrefix + 'abc$')).toThrow(/empty|damaged/);
    expect(() => decodePrompts(promptPrefix + Buffer.from('not json').toString('base64url'))).toThrow(/damaged/);
    expect(() => decodePrompts(promptPrefix + Buffer.from([0xff, 0xfe]).toString('base64url'))).toThrow(/damaged/);
  });
});

describe('persona share codes', () => {
  const persona = { name: 'Coach', tagline: '', greeting: '', instructions: 'Be kind.', starters: [] };

  it('round-trips a persona and leaves empty optional fields out of the code', () => {
    const code = encodePersona(persona);
    const data = JSON.parse(Buffer.from(code.split(':v1:')[1], 'base64url').toString('utf8'));
    expect(data).toEqual({ name: 'Coach', instructions: 'Be kind.' });
    expect(decodePersona(code)).toEqual(persona);
  });

  it('still reads the legacy prefix', () => {
    expect(decodePersona(pack(legacyPersonaPrefix, { name: 'Old', instructions: 'x' })).name).toBe('Old');
  });

  it('defaults unknown starter icons and keeps prompt spacing', () => {
    const result = validatePersona({ ...persona, starters: [{ title: 'Go', prompt: '  spaced  ', icon: 'unknown' }, { title: 'Fix', prompt: 'p', icon: ' bug ' }] });
    expect(result.starters[0]).toEqual({ title: 'Go', hint: '', prompt: '  spaced  ', icon: 'idea' });
    expect(result.starters[1].icon).toBe('bug');
  });

  it('rejects too many starters, repeated titles and missing names', () => {
    const starter = (title: string) => ({ title, prompt: 'p' });
    expect(() => validatePersona({ ...persona, starters: ['a', 'b', 'c', 'd', 'e'].map(starter) })).toThrow(/four/);
    expect(() => validatePersona({ ...persona, starters: [starter('Same'), starter('same')] })).toThrow(/unique/);
    expect(() => validatePersona({ ...persona, starters: 'x' })).toThrow(/four/);
    expect(() => validatePersona({ ...persona, name: '' })).toThrow();
    expect(() => validatePersona({ ...persona, instructions: undefined })).toThrow();
  });
});

describe('chat backups', () => {
  const thread = (id: string, updated: number, messages: Message[] = []): Thread =>
    ({ id, title: 'Chat ' + id, mode: 'chat', updated, messages } as Thread);

  it('round-trips a chat through a share code with statuses and file names', () => {
    const messages = [
      { id: '1', role: 'user', text: 'Hi', attachments: [{ name: 'a.txt' }], status: 'done' },
      { id: '2', role: 'assistant', text: 'Stopped', status: 'cancelled' },
      { id: '3', role: 'assistant', text: 'Oops', status: 'error' },
    ] as unknown as Message[];
    const [chat] = decodeChatBackup(encodeChatCode(thread('c1', 5, messages)));
    expect(chat).toMatchObject({ id: 'c1', title: 'Chat c1', updated: 5 });
    expect(chat.messages.map(message => [message.role, message.status])).toEqual([['user', 'done'], ['assistant', 'cancelled'], ['assistant', 'error']]);
    expect(chat.messages[0].text).toBe('Hi\n\n[file: a.txt]');
    expect(() => encodeChatCode({ ...thread('t', 1), temporary: true })).toThrow(/temporary/);
  });

  it('reads plain JSON with a byte order mark, skips staged turns and repeated ids, and sorts newest first', () => {
    const backup = { format: 'hydrogen-chat-backup', conversations: [
      { id: 'old', title: '', updatedAtEpochMs: 1, messages: [{ role: 'SYSTEM', content: 'note' }, { role: 'user', content: 'x', status: 'STAGED' }] },
      { id: 'new', title: 'New', updatedAtEpochMs: 9, systemPrompt: 'Be brief', messages: [{ role: 'Assistant', content: 'a', status: 'STREAMING', comparison: true }] },
      { id: 'new', title: 'Duplicate', messages: [] },
      { id: '', messages: [] },
    ] };
    const chats = decodeChatBackup('﻿' + JSON.stringify(backup));
    expect(chats.map(chat => chat.id)).toEqual(['new', 'old']);
    expect(chats[0]).toMatchObject({ title: 'New', systemPrompt: 'Be brief' });
    expect(chats[0].messages[0]).toMatchObject({ role: 'assistant', status: 'cancelled', displayOnly: true });
    expect(chats[1].title).toBe('Imported chat');
    expect(chats[1].messages).toHaveLength(1);
    expect(chats[1].messages[0]).toMatchObject({ role: 'tool', displayOnly: true });
  });

  it('rejects empty, foreign and damaged backups', () => {
    expect(() => decodeChatBackup('  ')).toThrow(/empty/);
    expect(() => decodeChatBackup('{nope')).toThrow(/not a valid/);
    expect(() => decodeChatBackup(JSON.stringify({ format: 'other', conversations: [] }))).toThrow(/supported/);
    expect(() => decodeChatBackup(JSON.stringify({ format: 'hydrogen-chat-backup', version: 2, conversations: [] }))).toThrow(/newer version/);
    expect(() => decodeChatBackup(JSON.stringify({ format: 'hydrogen-chat-backup', conversations: [{ id: 'a', messages: 'x' }] }))).toThrow(/damaged/);
    expect(() => decodeChatBackup(JSON.stringify({ format: 'hydrogen-chat-backup', conversations: [{ id: 'a', messages: [{ role: 'user', content: 3 }] }] }))).toThrow(/damaged/);
    expect(decodeChatBackup(pack(chatPrefix, { format: 'hydrogen-chat-backup', conversations: [] }))).toEqual([]);
  });

  it('merges only chats with new ids and counts the rest as skipped', () => {
    const result = mergeChats([thread('a', 1), thread('b', 5)], [thread('b', 9), thread('c', 3)]);
    expect(result.threads.map(chat => chat.id)).toEqual(['b', 'c', 'a']);
    expect(result).toMatchObject({ added: 1, skipped: 1 });
  });
});

describe('phone health', () => {
  const reply = (body: string, init: ResponseInit = {}) => (async () => new Response(body, init)) as unknown as typeof fetch;

  it('reads paired and running states and trims the version', async () => {
    expect(await phoneHealth(reply(JSON.stringify({ status: 'paired', version: 'v'.repeat(60) })))).toEqual({ status: 'paired', version: 'v'.repeat(40) });
    expect(await phoneHealth(reply(JSON.stringify({ status: 'idle' })))).toEqual({ status: 'running' });
  });

  it('treats errors, bad bodies and oversized replies as unreachable', async () => {
    expect(await phoneHealth(reply('{}', { status: 500 }))).toEqual({ status: 'unreachable' });
    expect(await phoneHealth(reply('not json'))).toEqual({ status: 'unreachable' });
    expect(await phoneHealth(reply(JSON.stringify({ status: 1 })))).toEqual({ status: 'unreachable' });
    expect(await phoneHealth(reply(JSON.stringify({ status: 'paired', pad: 'x'.repeat(9000) })))).toEqual({ status: 'unreachable' });
    expect(await phoneHealth((async () => { throw new Error('offline'); }) as unknown as typeof fetch)).toEqual({ status: 'unreachable' });
  });
});
