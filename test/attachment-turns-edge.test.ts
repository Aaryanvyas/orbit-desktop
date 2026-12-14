import { describe, expect, it } from 'vitest';
import { decodeText, limitText } from '../src/main/attachment-text';
import { attachmentContent, checkUploadBudget, fileBlock, type UploadReader } from '../src/main/attachment-turns';
import { ThinkingSplitter } from '../src/main/thinking';
import type { Attachment, Message } from '../src/shared';

const file = (id: string, extra: Partial<Attachment> = {}): Attachment =>
  ({ id, kind: 'text', name: id + '.txt', mime: 'text/plain', size: 10, chars: 10, ...extra });
const user = (id: string, text: string, attachments?: Attachment[]): Message => ({ id, role: 'user', text, attachments });
const reply = (id: string, text: string): Message => ({ id, role: 'assistant', text });

function reader(texts: Record<string, string> = {}): UploadReader & { reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    async text(id) { reads.push(id); return texts[id] ?? 'body of ' + id; },
    async image(id) { reads.push(id); return { file: file(id, { kind: 'image', mime: 'image/png' }), data: Buffer.from([1, 2, 3]) }; },
  };
}

describe('decodeText', () => {
  it('reads UTF-8, UTF-16LE and UTF-16BE from their byte order marks', () => {
    expect(decodeText(new TextEncoder().encode('café \u{1F680}'))).toBe('café \u{1F680}');
    expect(decodeText(Uint8Array.from([0xff, 0xfe, 0x48, 0x00, 0x69, 0x00]))).toBe('Hi');
    expect(decodeText(Uint8Array.from([0xfe, 0xff, 0x00, 0x48, 0x00, 0x69]))).toBe('Hi');
  });

  it('refuses bytes that are not valid UTF-8', () => {
    expect(() => decodeText(Uint8Array.from([0x61, 0xc3, 0x28]))).toThrow();
  });

  it('decodes an empty file to an empty string', () => {
    expect(decodeText(new Uint8Array())).toBe('');
  });
});

describe('limitText', () => {
  it('never splits a surrogate pair at the limit', () => {
    const text = 'ab\u{1F680}cd';
    expect(limitText(text, 3)).toEqual({ text: 'ab', truncated: true });
    expect(limitText(text, 4)).toEqual({ text: 'ab\u{1F680}', truncated: true });
  });

  it('reports no truncation at exactly the limit', () => {
    expect(limitText('abc', 3)).toEqual({ text: 'abc', truncated: false });
    expect(limitText('', 0)).toEqual({ text: '', truncated: false });
  });
});

describe('fileBlock', () => {
  it('escapes the file name and adds the page count only when known', () => {
    const block = fileBlock(file('x', { name: 'a "b" <c> & d.pdf', pages: 3 }), 'text');
    expect(block).toBe('<file name="a &quot;b&quot; &lt;c&gt; &amp; d.pdf" pages="3">\ntext\n</file>');
    expect(fileBlock(file('y'), '')).toBe('<file name="y.txt">\n\n</file>');
  });
});

describe('checkUploadBudget', () => {
  it('ignores images and older messages when counting characters', () => {
    const big = file('big', { chars: 150_000 });
    const old = [user('o1', 'old', [big]), user('o2', 'old', [big])];
    const recent = Array.from({ length: 6 }, (_, index) => user('r' + index, 'hi'));
    expect(() => checkUploadBudget([...old, ...recent])).not.toThrow();
    const images = [user('i', 'pics', [file('p', { kind: 'image', chars: 900_000 })])];
    expect(() => checkUploadBudget(images)).not.toThrow();
  });

  it('refuses more than 200,000 characters across the recent turns', () => {
    const messages = [user('a', '', [file('a', { chars: 100_000 })]), user('b', '', [file('b', { chars: 100_001 })])];
    expect(() => checkUploadBudget(messages)).toThrow(/too long for one message/);
    expect(() => checkUploadBudget([user('c', '', [file('c', { chars: 200_000 })])])).not.toThrow();
  });
});

describe('attachmentContent', () => {
  it('names earlier files instead of reading them when there is no reader', async () => {
    const result = await attachmentContent([user('a', 'see this', [file('one'), file('two')]), reply('b', 'ok')]);
    expect(result).toEqual(['see this\n\n[earlier file: one.txt]\n\n[earlier file: two.txt]', 'ok']);
  });

  it('only reads files from the six most recent user turns', async () => {
    const messages: Message[] = [user('first', '', [file('early')])];
    for (let index = 0; index < 6; index++) messages.push(user('u' + index, 'turn ' + index));
    messages.push(user('last', 'now', [file('late')]));
    const source = reader();
    const result = await attachmentContent(messages, source);
    expect(source.reads).toEqual(['late']);
    expect(result[0]).toBe('[earlier file: early.txt]');
    expect(result.at(-1)).toBe('<file name="late.txt">\nbody of late\n</file>\n\nnow');
  });

  it('sends images as data URLs after the text and leaves out an empty text part', async () => {
    const result = await attachmentContent([user('a', '', [file('pic', { kind: 'image' })])], reader());
    expect(result).toEqual([[{ type: 'image_url', image_url: { url: 'data:image/png;base64,AQID' } }]]);
  });

  it('ignores attachments on assistant turns', async () => {
    const turn: Message = { ...reply('a', 'answer'), attachments: [file('stray')] };
    const source = reader();
    expect(await attachmentContent([turn], source)).toEqual(['answer']);
    expect(source.reads).toEqual([]);
  });

  it('refuses when the text read from disk is longer than the saved counts', async () => {
    const messages = [user('a', '', [file('a', { chars: 1 })]), user('b', '', [file('b', { chars: 1 })])];
    const source = reader({ a: 'x'.repeat(150_000), b: 'y'.repeat(60_000) });
    await expect(attachmentContent(messages, source)).rejects.toThrow(/too long/);
  });
});

describe('ThinkingSplitter edge cases', () => {
  it('passes everything through once the answer has started', () => {
    const split = new ThinkingSplitter();
    expect(split.push('Hello')).toEqual({ thinking: '', answer: 'Hello' });
    expect(split.push('<think>late</think>')).toEqual({ thinking: '', answer: '<think>late</think>' });
    expect(split.finish()).toEqual({ thinking: '', answer: '' });
  });

  it('holds back a partial closing tag until it can tell', () => {
    const split = new ThinkingSplitter();
    expect(split.push('<think>abc</')).toEqual({ thinking: 'abc', answer: '' });
    expect(split.push('b>')).toEqual({ thinking: '</b>', answer: '' });
    expect(split.push('</think>end')).toEqual({ thinking: '', answer: 'end' });
  });

  it('keeps unicode inside the reasoning intact', () => {
    const split = new ThinkingSplitter();
    const chunks = ['<thinking>思考 \u{1F914}', '</thinking>答'].map(chunk => split.push(chunk));
    expect(chunks.map(chunk => chunk.thinking).join('')).toBe('思考 \u{1F914}');
    expect(chunks.map(chunk => chunk.answer).join('')).toBe('答');
  });

  it('does not treat a different leading tag as reasoning', () => {
    const split = new ThinkingSplitter();
    expect(split.push('<th')).toEqual({ thinking: '', answer: '' });
    expect(split.push('ead>')).toEqual({ thinking: '', answer: '<thead>' });
  });
});
