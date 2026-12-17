import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { readHistoryExport } from '../src/main/history-import';
import { decodeHistory } from '../src/main/history-codec';
import { contextTurns } from '../src/main/compaction';
import { lastGoal } from '../src/main/continuity';

const bytes = (value: unknown) => Buffer.from(JSON.stringify(value));
const read = (value: unknown, existing: string[] = []) => readHistoryExport(bytes(value), existing, 3000);
function node(parent: string | null, role = 'user', text = 'Where?', extra: object = {}) {
  return { parent, message: { author: { role }, content: { content_type: 'text', parts: [text] }, ...extra } };
}
const sample = {
  conversation_id: 'original', id: 'unused', title: '  Transit\n\t  notes ', create_time: 1, update_time: 2.5,
  mapping: { a: node(null), b: node('a', 'assistant', 'Platform 2') },
};

it('imports only the current path, never instructions, assets, actions, thought or hidden fields', () => {
  const value = { ...sample, current_node: 'reply', system_prompt: 'omit', workspace: 'omit', is_archived: true,
    mapping: {
      root: { parent: null, message: null }, system: node('root', 'system', 'omit'), user: node('system', 'user', '', {
        content: { content_type: 'multimodal_text', parts: ['Where ', { asset_pointer: 'omit' }, 'next?'] },
      }),
      alternate: node('user', 'assistant', 'omit'), thinking: node('user', 'assistant', 'omit', { channel: 'analysis' }),
      hidden: node('thinking', 'assistant', 'omit', { metadata: { is_visually_hidden_from_conversation: true } }),
      setup: node('hidden', 'user', 'omit', { metadata: { is_user_system_message: true } }),
      note: node('setup', 'assistant', 'omit', { metadata: { is_hidden: true } }),
      tool: node('note', 'assistant', 'omit', { recipient: 'tool' }), result: node('tool', 'tool', 'omit'),
      code: node('result', 'assistant', '', { content: { content_type: 'code', parts: ['omit'] } }),
      reply: node('code', 'assistant', '北 → 南', { channel: 'final', recipient: 'all', tool_calls: ['omit'] }),
    } };
  const { chats: [chat], duplicates, skipped } = read([value]);
  expect({ duplicates, skipped }).toEqual({ duplicates: 0, skipped: 0 });
  expect(chat).toMatchObject({ id: 'import-' + createHash('sha256').update('orbit-history:chat:original').digest('hex'),
    title: 'Transit notes', mode: 'chat', updated: 2500, archived: true });
  expect(chat.messages.map(m => [m.role, m.text])).toEqual([['user', 'Where next?'], ['assistant', '北 → 南']]);
  expect(chat.messages.every(m => m.status === 'done' && m.displayOnly && m.inherited)).toBe(true);
  expect(JSON.stringify(chat)).not.toMatch(/omit|original|unused|asset_pointer/);
  const reopened = decodeHistory(JSON.stringify({ threads: [chat] }));
  expect(reopened.problem).toBeUndefined();
  expect(contextTurns(reopened.data.threads[0].messages)).toEqual([]);
  expect(lastGoal(reopened.data.threads[0].messages)).toBe('');
});

it('skips ambiguous or broken paths rather than guessing or combining alternate replies', () => {
  const cycle = { x: node('y'), y: node('x') };
  const skipped = [{ mapping: cycle, current_node: 'x' }, { mapping: { ...sample.mapping, ...cycle } },
    { mapping: { a: node('missing') } }, { mapping: { a: node(null), b: node(null) } }, { ...sample, current_node: 'toString' },
    { ...sample, current_node: {} }, { mapping: { a: node(null, 'tool') } }, { mapping: { a: node(null, 'user', '  ') } }];
  expect(read([...skipped, sample])).toMatchObject({ chats: [{ title: 'Transit notes' }], skipped: skipped.length, duplicates: 0 });
});

it('deduplicates reordered files before or after a local rename and falls back to visible turns without an ID', () => {
  const unnamed = { mapping: sample.mapping };
  const reversed = { title: 'New label', mapping: { b: sample.mapping.b, a: sample.mapping.a } };
  const initial = read([sample, unnamed, reversed, { ...sample, id: 'new', mapping: { a: node(null, 'user', 'Edited') } }]);
  expect(initial.duplicates).toBe(2);
  expect(initial.chats).toHaveLength(2);
  initial.chats[0].title = 'My title';
  expect(read([reversed, sample], initial.chats.map(item => item.id))).toEqual({ chats: [], duplicates: 2, skipped: 0 });
  expect(initial.chats[0].title).toBe('My title');
  expect(read([{ mapping: { a: node(null, 'assistant') } }]).chats[0].id).not.toBe(initial.chats[1].id);
});

it('accepts a BOM, quoted separators, escaped quotes and non-ASCII text, using visible time but no future date', () => {
  const text = '}} \\ " [ ,  \n{ 👋';
  const file = [{ title: '', update_time: 5, mapping: { a: node(null, 'user', text, { create_time: 2.125 }) } }, sample];
  const result = readHistoryExport(Buffer.from('\ufeff\n' + JSON.stringify(file, null, 2)), [], 3000);
  expect(result.chats[1]).toMatchObject({ title: 'Imported chat', updated: 2125, messages: [{ text }] });
  expect(read([])).toEqual({ chats: [], duplicates: 0, skipped: 0 });
});

it('masks apparent private fields in titles and turns and never treats markup as an operation', () => {
  const address = ['demo', 'example.test'].join('@');
  const literal = '<button>Open</button>';
  const file = [{ title: address, mapping: { a: node(null, 'user', 'password: sample ' + address),
    b: node('a', 'assistant', literal, { metadata: { attachments: ['other'] } }) } }];
  const { chats: [chat] } = read(file);
  expect(chat.title).toBe('[hidden]');
  expect(chat.messages[0].text).toBe('password: [hidden] [hidden]');
  expect(chat.messages[1].text).toBe(literal);
  expect(chat.messages[1].attachments).toBeUndefined();
});

it('rejects a damaged, non-UTF-8 or ambiguous file without leaking its text or returning a partial batch', () => {
  for (const input of ['', 'missing', '{}', '[{},]', '[{} {}]', '[] []', '[{"x":1,"\\u0078":2}]', '[{"a":true},null]',
    JSON.stringify([sample]) + ' private-fragment', '[{"private-fragment":', '[{"mapping":{"a":{"message":{}}}]']) {
    expect(() => readHistoryExport(Buffer.from(input), [])).toThrow(/^Choose conversations\.json .*export\.$/);
  }
  const invalid = Buffer.concat([Buffer.from('[{"a":"'), Buffer.of(255), Buffer.from('"}]')]);
  expect(() => readHistoryExport(invalid, [])).toThrow('Choose conversations');
  expect(() => read([{ ...sample, title: '\ud800' }])).toThrow('Choose conversations');
});

it('bounds nested metadata, strings, records and retained text, even if valid chats came first', () => {
  const deep = '[{"other":' + '['.repeat(65) + '0' + ']'.repeat(65) + '}]';
  expect(() => readHistoryExport(Buffer.from(deep), [])).toThrow('too large');
  expect(() => read([{ other: 'x'.repeat(2_000_000) }])).toThrow('too large');
  expect(() => read(new Array(5001).fill({}))).toThrow('too large');
  expect(() => read([sample, { mapping: { a: node(null, 'user', 'x'.repeat(256_001)) } }])).toThrow('too large');
});
