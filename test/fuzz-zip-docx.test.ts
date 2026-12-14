import { describe, expect, it } from 'vitest';
import { docxText, hasDocxDocument } from '../src/main/docx';
import { fixtureDocx, fixtureZip } from '../src/main/docx-fixture';
import { crc32, hasZipEntry, readZipEntry, zipLocalSignature } from '../src/main/zip';
import { createRandom } from './helpers/random';

const limits = { maxEntries: 50, maxOutputLength: 1_000_000 };

/**
 * Errors the readers raise on purpose: their own messages, zlib's data errors, and zlib's output cap
 * (ERR_BUFFER_TOO_LARGE) when a damaged size field understates the entry. A TypeError, or a RangeError
 * from reading past the end of the buffer, would mean an unchecked read.
 */
function expectOwnError(error: unknown) {
  expect(error).toBeInstanceOf(Error);
  expect(error).not.toBeInstanceOf(TypeError);
  if (error instanceof RangeError) expect((error as NodeJS.ErrnoException).code).toBe('ERR_BUFFER_TOO_LARGE');
}

function attempt<T>(work: () => T): T | undefined {
  try { return work(); } catch (error) { expectOwnError(error); return undefined; }
}

describe('zip reader robustness', () => {
  it('round trips random entries, stored or deflated', () => {
    const random = createRandom(0x21b0);
    for (let round = 0; round < 80; round++) {
      const files: Record<string, Uint8Array> = {};
      const count = 1 + random.int(4);
      for (let index = 0; index < count; index++) files['dir/file-' + index + '.bin'] = random.bytes(random.int(400));
      const zip = fixtureZip(files, { stored: random.bool(), descriptor: random.bool() });
      for (const [name, bytes] of Object.entries(files)) {
        expect(hasZipEntry(zip, name, 50)).toBe(true);
        expect(Buffer.from(readZipEntry(zip, name, limits)).equals(Buffer.from(bytes))).toBe(true);
      }
      expect(hasZipEntry(zip, 'missing', 50)).toBe(false);
    }
  });

  it('never fails with an unchecked read on random bytes, truncations or bit flips', () => {
    const random = createRandom(0x0217);
    const valid = fixtureZip({ 'a.txt': 'hello '.repeat(30), 'b.txt': 'world' });
    for (let round = 0; round < 400; round++) {
      const input = round % 3 === 0 ? Buffer.concat([zipLocalSignature, random.bytes(random.int(120))])
        : round % 3 === 1 ? random.truncate(valid) : random.mutate(valid, 1 + random.int(8));
      attempt(() => hasZipEntry(input, 'a.txt', 50));
      const bytes = attempt(() => readZipEntry(input, 'a.txt', limits));
      if (bytes) expect(bytes.length).toBeLessThanOrEqual(limits.maxOutputLength);
    }
  });

  it('keeps crc32 stable for the same input', () => {
    const random = createRandom(0xc3c3);
    for (let round = 0; round < 100; round++) {
      const bytes = random.bytes(random.int(200));
      const value = crc32(bytes);
      expect(value).toBe(crc32(Buffer.from(bytes)));
      expect(value >>> 0).toBe(value);
    }
  });
});

describe('Word reader robustness', () => {
  const tags = ['<w:p>', '</w:p>', '<w:r>', '</w:r>', '<w:t>', '</w:t>', '<w:t xml:space="preserve">', '<w:tab/>', '<w:br/>',
    '<w:delText>', '</w:delText>', '<!--', '-->', '<![CDATA[', ']]>', '&amp;', '&#x41;', '&#0;', '<', '>', '"', "'"];

  it('extracts text or raises its own error for random XML soup', () => {
    const random = createRandom(0xd0c5);
    for (let round = 0; round < 250; round++) {
      let body = '';
      const parts = random.int(30);
      for (let index = 0; index < parts; index++) body += random.bool(0.6) ? random.pick(tags) : random.unicode(10);
      const result = attempt(() => docxText(fixtureDocx(body)));
      if (result) {
        expect(typeof result.text).toBe('string');
        expect(typeof result.truncated).toBe('boolean');
      }
    }
  });

  it('keeps plain paragraphs intact', () => {
    const random = createRandom(0x7e57);
    for (let round = 0; round < 80; round++) {
      const words = Array.from({ length: 1 + random.int(4) }, () => random.string(12, 'abcdefghijklmnopqrstuvwxyz0123456789 ').trim() || 'x');
      const body = words.map(word => '<w:p><w:r><w:t>' + word + '</w:t></w:r></w:p>').join('');
      const result = docxText(fixtureDocx(body));
      for (const word of words) expect(result.text).toContain(word);
    }
  });

  it('never throws an unchecked error on damaged documents', () => {
    const random = createRandom(0xbad0);
    const valid = fixtureDocx('<w:p><w:r><w:t>Some document text</w:t></w:r></w:p>');
    for (let round = 0; round < 300; round++) {
      const input = round % 2 ? random.truncate(valid) : random.mutate(valid, 1 + random.int(6));
      attempt(() => hasDocxDocument(input));
      attempt(() => docxText(input));
    }
  });
});
