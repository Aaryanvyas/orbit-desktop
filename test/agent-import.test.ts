import { describe, expect, it } from 'vitest';
import { parseAgentSession } from '../src/main/agent-import';

const jsonl = (...lines: object[]) => lines.map(line => JSON.stringify(line)).join('\n') + '\n';

describe('Claude Code sessions', () => {
  const session = jsonl(
    { type: 'summary', summary: 'Parser fix' },
    { type: 'user', sessionId: 'abc-123', timestamp: '2026-12-10T09:00:00Z', message: { role: 'user', content: '<command-name>/clear</command-name>' } },
    { type: 'user', sessionId: 'abc-123', isMeta: true, message: { role: 'user', content: 'Caveat: hidden' } },
    { type: 'user', sessionId: 'abc-123', timestamp: '2026-12-10T09:01:00Z', message: { role: 'user', content: 'Fix the parser\nIt drops spaces.<system-reminder>internal</system-reminder>' } },
    { type: 'assistant', timestamp: '2026-12-10T09:01:05Z', message: { role: 'assistant', content: [{ type: 'thinking', thinking: 'secret plan' }, { type: 'text', text: 'Looking at it.' }] } },
    { type: 'assistant', timestamp: '2026-12-10T09:01:06Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Read', input: { path: 'a' } }] } },
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'file text' }] } },
    { type: 'assistant', isSidechain: true, message: { role: 'assistant', content: [{ type: 'text', text: 'From a sub-agent' }] } },
    { type: 'assistant', timestamp: '2026-12-10T09:02:00Z', message: { role: 'assistant', content: [{ type: 'text', text: 'Fixed it.' }] } },
  ) + '{"type":"user","message":{"role":"us';

  it('keeps the conversation text and leaves out tools, thinking and the agent\'s own context', () => {
    const chat = parseAgentSession(session, 5);
    expect(chat).toMatchObject({ id: 'import-claude-abc-123', title: 'Claude Code: Fix the parser', mode: 'chat', updated: Date.parse('2026-12-10T09:02:00Z') });
    expect(chat.messages.map(message => [message.role, message.text])).toEqual([
      ['user', 'Fix the parser\nIt drops spaces.'],
      ['assistant', 'Looking at it.\n\nFixed it.'],
    ]);
    expect(JSON.stringify(chat)).not.toMatch(/secret plan|file text|sub-agent|internal/);
  });

  it('gives the same session the same id', () => {
    expect(parseAgentSession(session).id).toBe(parseAgentSession(session).id);
  });
});

describe('Codex sessions', () => {
  it('reads response items and skips developer and environment messages', () => {
    const chat = parseAgentSession(jsonl(
      { timestamp: '2026-12-11T10:00:00Z', type: 'session_meta', payload: { id: 'rollout-77', cwd: '/work' } },
      { type: 'response_item', payload: { type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'Rules' }] } },
      { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>cwd</environment_context>' }] } },
      { timestamp: '2026-12-11T10:01:00Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Add a test' }] } },
      { type: 'event_msg', payload: { type: 'user_message', message: 'Add a test' } },
      { type: 'response_item', payload: { type: 'function_call', name: 'shell', arguments: '{}' } },
      { timestamp: '2026-12-11T10:03:00Z', type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Added.' }] } },
    ));
    expect(chat).toMatchObject({ id: 'import-codex-rollout-77', title: 'Codex: Add a test', updated: Date.parse('2026-12-11T10:03:00Z') });
    expect(chat.messages.map(message => [message.role, message.text])).toEqual([['user', 'Add a test'], ['assistant', 'Added.']]);
  });
});

it('explains files it cannot use', () => {
  expect(() => parseAgentSession('{"format":"hydrogen-chat-backup"}')).toThrow('not a Claude Code or Codex session');
  expect(() => parseAgentSession('not json')).toThrow('not a Claude Code or Codex session');
  expect(() => parseAgentSession(jsonl({ type: 'session_meta', payload: { id: 'x' } }))).toThrow('no conversation to import');
});
