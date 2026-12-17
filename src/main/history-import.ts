import { createHash } from 'node:crypto';
import type { Message, Thread } from '../shared';
import { phoneText } from './bridge/privacy';

export const historyImportBytes = 128_000_000;
export type HistoryBatch = { chats: Thread[]; duplicates: number; skipped: number };
type Fields = Record<string, unknown>;
const fields = (value: unknown): value is Fields => !!value && typeof value === 'object' && !Array.isArray(value);
const identifier = (value: unknown): value is string => typeof value === 'string' && value.length <= 256 &&
  !!value.trim() && !/[\ud800-\udfff]/u.test(value);
const opaque = (scope: string, key: string) => createHash('sha256').update('orbit-history:' + scope + ':' + key).digest('hex');
const [arrayStart, arrayEnd, objectStart, objectEnd, comma, quote, slash, colon] =
  Buffer.from('[]{},"\\:');
const tooLarge = 'This history is too large. Choose a smaller conversation file.';
const invalid = 'Choose conversations.json or a numbered conversation file from the extracted export.';
function limit(ok: boolean) { if (!ok) throw new Error(tooLarge); }

/**
 * Frame one bounded array item at a time. Do not build the entire export's object graph.
 * JSON.parse still validates each object; preflight excludes duplicate fields (including
 * escaped spellings), excessive nesting, huge strings and object-heavy metadata first.
 */
function* entries(source: Uint8Array): Generator<Fields> {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let i = source[0] === 0xef && source[1] === 0xbb && source[2] === 0xbf ? 3 : 0;
  function space() {
    while (source[i] === 32 || source[i] === 9 || source[i] === 13 || source[i] === 10) i++;
  }
  space();
  if (source[i++] !== arrayStart) throw new Error(invalid);
  space();
  for (let count = 0; source[i] !== arrayEnd; count++) {
    limit(count < 5000);
    if (count) {
      if (source[i++] !== comma) throw new Error(invalid);
      space();
    }
    if (source[i] !== objectStart) throw new Error(invalid);
    const start = i;
    const keys: Set<string>[] = [];
    let tokens = 0;
    do {
      if (i >= source.length) throw new Error(invalid);
      const c = source[i++];
      if (c === objectStart || c === arrayStart) { keys.push(new Set()); tokens++; }
      else if (c === objectEnd || c === arrayEnd) keys.pop();
      else if (c === comma) tokens++;
      else if (c === quote) {
        const first = i - 1;
        while (i < source.length && source[i] !== quote) i += source[i] === slash ? 2 : 1;
        const end = ++i;
        limit(end - first <= 2_000_000);
        space();
        if (source[i] === colon) {
          const name = JSON.parse(decoder.decode(source.subarray(first, end))) as string;
          const scope = keys.at(-1)!;
          limit(name.length <= 256 && scope.size < 10_000);
          if (scope.has(name)) throw new Error(invalid);
          scope.add(name);
        }
      }
      limit(keys.length < 64 && tokens <= 500_000 && i - start <= 16_000_000);
    } while (keys.length);
    yield JSON.parse(decoder.decode(source.subarray(start, i)));
    space();
  }
  i++;
  space();
  if (i !== source.length) throw new Error(invalid);
}

function localText(value: string) {
  if (/[\ud800-\udfff]/u.test(value)) throw new Error(invalid);
  if (/-----BEGIN [^-]*PRIVATE KEY-----/i.test(value)) return '[hidden]';
  const text = phoneText(value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ''));
  return text.includes('@') ? text.replace(/[\p{L}\p{N}._%+\-]{1,128}@[\p{L}\p{N}.\-]{1,255}/gu, '[hidden]') : text;
}

function visible(value: unknown) {
  if (!fields(value) || !fields(value.author) || !fields(value.content)) return;
  const { author: { role }, recipient, channel, metadata, content: { content_type: kind, parts } } = value;
  if ((role !== 'user' && role !== 'assistant') || (recipient != null && recipient !== 'all') ||
      (channel != null && channel !== 'final') || (kind !== 'text' && kind !== 'multimodal_text') || !Array.isArray(parts)) return;
  if (metadata != null && (!fields(metadata) || ['is_visually_hidden_from_conversation', 'is_user_system_message', 'is_hidden']
    .some(key => Object.hasOwn(metadata, key) && metadata[key] !== false))) return;
  // Asset descriptors, file pointers and generated tool output are not text.
  const text = parts.filter(part => typeof part === 'string').join('');
  limit(text.length <= 256_000);
  if (text.trim()) return { role, text, time: value.create_time } as const;
}

function conversation(entry: Fields, now: number): Thread | undefined {
  const { mapping, current_node: current } = entry;
  if (!fields(mapping)) return;
  let cursor = current;
  if (current == null) {
    const leaves = new Set(Object.keys(mapping));
    for (const node of Object.values(mapping)) if (fields(node) && identifier(node.parent)) leaves.delete(node.parent);
    if (leaves.size !== 1) return;
    cursor = leaves.values().next().value;
  }
  const visited = new Set<string>();
  const path = [];
  let chars = 0;
  while (cursor != null) {
    if (!identifier(cursor) || visited.has(cursor) || !Object.hasOwn(mapping, cursor)) return;
    const node = mapping[cursor];
    if (!fields(node)) return;
    visited.add(cursor);
    const turn = visible(node.message);
    if (turn) {
      chars += turn.text.length;
      limit(chars <= 2_000_000);
      path.push({ ...turn, key: cursor });
    }
    cursor = node.parent;
  }
  if (!path.length || (current == null && visited.size !== Object.keys(mapping).length)) return;
  path.reverse();
  const source = entry.conversation_id ?? entry.id;
  if (source != null && !identifier(source)) return;
  // Keep the same source digest as the phone reader. Without an export ID only ordered
  // visible text counts, not titles, file names, metadata or JSON property order.
  const digest = createHash('sha256');
  if (!source) for (const turn of path) digest.update(turn.role.toUpperCase() + ':' + turn.text.length + ':' + turn.text);
  const key = source ? opaque('chat', source) : opaque('path', digest.digest('hex'));
  const messages: Message[] = [];
  const time = (s: unknown) => typeof s === 'number' && s >= 0 && s * 1000 <= now ? Math.floor(s * 1000) : 0;
  let updated = Math.max(time(entry.create_time), time(entry.update_time));
  for (const turn of path) {
    const text = localText(turn.text);
    if (!text.trim()) continue;
    updated = Math.max(updated, time(turn.time));
    // Local reference only: no provider context, retries, unfinished replies or approvals.
    messages.push({ id: opaque(key, turn.key), role: turn.role, text, status: 'done', displayOnly: true, inherited: true });
  }
  if (!messages.length) return;
  const label = typeof entry.title === 'string' && entry.title.length <= 4096 ? localText(entry.title) : '';
  const title = label.replace(/\s+/g, ' ').trim().slice(0, 100).replace(/[\ud800-\udbff]$/, '') || 'Imported chat';
  return { id: 'import-' + key, title, mode: 'chat', messages, updated, archived: entry.is_archived === true };
}

export function readHistoryExport(bytes: Uint8Array, existing: readonly string[], now = Date.now()): HistoryBatch {
  const seen = new Set(existing);
  const chats: Thread[] = [];
  let skipped = 0, duplicates = 0, turns = 0, chars = 0;
  try {
    limit(bytes.byteLength <= historyImportBytes);
    for (const entry of entries(bytes)) {
      const chat = conversation(entry, now);
      if (!chat) { skipped++; continue; }
      if (seen.has(chat.id)) { duplicates++; continue; }
      turns += chat.messages.length;
      for (const turn of chat.messages) chars += turn.text.length;
      limit(turns <= 50_000 && chars <= 10_000_000);
      seen.add(chat.id);
      chats.push(chat);
    }
  } catch (error) {
    // Decoder and syntax errors can echo the source. Never forward their details.
    throw new Error(error instanceof Error && error.message === tooLarge ? tooLarge : invalid);
  }
  return { chats: chats.sort((a, b) => b.updated - a.updated), skipped, duplicates };
}
