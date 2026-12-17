import { expect, it } from 'vitest';
import type { Message, Thread } from '../src/shared';
import { chatCarry } from '../src/main/relay-carry';
import { defaultReplyStyle } from '../src/main/system-prompt';
import { estimateContext } from '../src/main/compaction';
import { continuationPrompt } from '../src/main/reply-journal';

function conversation(pairs: number): Thread {
  const messages: Message[] = [];
  for (let index = 1; index <= pairs; index++) {
    messages.push({ id: 'q' + index, role: 'user', text: 'Question ' + index, status: 'done' });
    messages.push({ id: 'a' + index, role: 'assistant', text: 'Reply ' + index, thinking: 'Private thought', status: 'done' });
  }
  messages.push({ id: 'now', role: 'user', text: 'What changed?', status: 'done' });
  return { id: 'chat', mode: 'chat', updated: 1, title: 'Not in the request', messages };
}

it.each([['light', 4], ['balanced', 10], ['full', 12]] as const)('builds %s with %i complete recent exchanges plus the active message', (mode, count) => {
  const thread = conversation(12);
  const copy = structuredClone(thread);
  const next = chatCarry(thread, thread.messages, defaultReplyStyle, mode)!;
  expect(next.summarized).toBe(12 - count);
  expect(next.messages.slice(-1 - count * 2).map(turn => turn.text)).toEqual(thread.messages.slice(-1 - count * 2).map(turn => turn.text));
  expect(next.messages).toHaveLength(1 + count * 2 + (count < 12 ? 1 : 0));
  if (count < 12) expect(next.messages[0].text).toContain('Question 1');
  expect(next.system).toBe(defaultReplyStyle);
  expect(next.full).toBe(estimateContext(defaultReplyStyle, thread.messages));
  expect(next.carried).toBe(estimateContext(defaultReplyStyle, next.messages));
  expect(next.required).toBeGreaterThan(next.carried);
  expect(JSON.stringify(next)).not.toMatch(/Private thought|Not in the request|q1"/);
  expect(thread).toEqual(copy);
});

it('rolls old excerpts into a bounded local summary without losing the goal or active text', () => {
  const thread = conversation(40);
  for (const row of thread.messages.slice(0, 78)) row.text += ' some sample words'.repeat(150);
  const carry = chatCarry(thread, thread.messages, defaultReplyStyle, 'light')!;
  expect(carry.messages[0].text).toContain('Question 1');
  expect(carry.messages[0].text).toContain('Reply 36');
  expect(carry.messages[0].text).not.toContain('Question 37');
  expect(carry.messages[0].text.length).toBeLessThan(7000);
  expect(carry.carried).toBeLessThan(carry.full);
  expect(carry.messages.at(-1)?.text).toBe('What changed?');
});

it('does not silently shorten Full and accounts for multilingual text by UTF-8 bytes', () => {
  const thread = conversation(3);
  thread.messages[0].text = '示例文字'.repeat(22000);
  expect(chatCarry(thread, thread.messages, defaultReplyStyle, 'full')).toBeUndefined();
  thread.messages[0].text = '示例文字';
  const carry = chatCarry(thread, thread.messages, defaultReplyStyle, 'full')!;
  expect(carry.required).toBeGreaterThan(Buffer.byteLength(defaultReplyStyle + thread.messages.map(x => x.text).join('')));
});

it('omits passive cards, never sends internal metadata, and continues only the visible reply', () => {
  const thread = conversation(1);
  thread.messages.splice(2, 0, { id: 'other', role: 'assistant', status: 'done', displayOnly: true, text: 'Private card' });
  const partial = '1. One\n2. Two';
  const carry = chatCarry(thread, thread.messages, defaultReplyStyle, 'full', partial)!;
  expect(carry.messages.map(x => x.text)).toEqual(['Question 1', 'Reply 1', 'What changed?', partial, continuationPrompt(partial)]);
  for (const message of carry.messages) expect(Object.keys(message)).toEqual(['id', 'role', 'text']);
});

it('rejects hidden prompt additions, unsafe scopes, files, unfinished turns and commands', () => {
  const t = conversation(2);
  for (const change of [{ temporary: true }, { archived: true }, { persona: 'private' }, { systemPrompt: 'private' }, { mode: 'plan' }, { mode: 'act' }, { id: 'import-example' },
    { projectId: 'folder' }, { workspace: 'folder' }, { steps: [{}] }, { summary: {} }, { options: { webSearch: true } },
    { todos: [{}] }, { plan: 'task' }, { workspaceId: 'folder' }, { resume: {} }, { finished: true }]) {
    expect(chatCarry({ ...t, ...change } as Thread, t.messages, defaultReplyStyle, 'balanced')).toBeUndefined();
  }
  for (const change of [{ inherited: true }, { toolId: 'result' }, { toolCalls: [{}] }, { role: 'tool' }, { attachments: [{}] },
    { photoBatch: true }, { search: {} }, { uploadReceipt: 'files' }, { status: 'error' }, { status: 'streaming' }, { status: 'cancelled' }]) {
    const turns = [{ ...t.messages[0], ...change } as Message, ...t.messages.slice(1)];
    expect(chatCarry(t, turns, defaultReplyStyle, 'light')).toBeUndefined();
  }
  expect(chatCarry(t, t.messages, defaultReplyStyle, 'other' as 'full')).toBeUndefined();
  expect(chatCarry(t, t.messages, defaultReplyStyle + '\n\nMemory: not approved', 'light')).toBeUndefined();
});

it('declines credential-shaped text even when it appears in distant history or partial output', () => {
  const thread = conversation(20);
  for (const text of ['Authorization:', 'password =', 'ｐａｓｓｗｏｒｄ：', '密钥是', 'pass\u200bword:', 'data:image/png;base64,', 'Bearer [redacted]', 'https://sample@host.example']) {
    expect(chatCarry(thread, thread.messages, defaultReplyStyle, 'light', text)).toBeUndefined();
    const turns = [{ ...thread.messages[0], text }, ...thread.messages.slice(1)];
    expect(chatCarry(thread, turns, defaultReplyStyle, 'light')).toBeUndefined();
  }
});

it('refuses text that could hide or reorder a review while keeping multilingual chat eligible', () => {
  const thread = conversation(1);
  for (const text of ['a\u0000b', 'a\u202eb', 'a\u2066b', 'a\ud800b']) {
    expect(chatCarry(thread, thread.messages, defaultReplyStyle, 'balanced', text)).toBeUndefined();
  }
  expect(chatCarry(thread, thread.messages, defaultReplyStyle, 'balanced', '世界\nمرحبا\t🌅')).toBeDefined();
});
