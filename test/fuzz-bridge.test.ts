import { describe, expect, it } from 'vitest';
import { Assembler, FrameReader, frame, maxPiece, pieces } from '../src/main/bridge/frames';
import { ProtocolError, decodeQr, encodeQr, parseRequest, qrPrefix } from '../src/main/bridge/protocol';
import { PhoneStream, phoneText } from '../src/main/bridge/privacy';
import { createRandom, deeplyNested } from './helpers/random';

/** Fake credentials are built at run time so no key-shaped text sits in the source. */
const fakeToken = (random: ReturnType<typeof createRandom>) =>
  random.pick(['s' + 'k-', 'gs' + 'k_', 'AI' + 'za', 'gh' + 'p_', 'github' + '_pat_', 'xo' + 'xb-'])
  + Array.from({ length: 12 + random.int(30) }, () => random.pick([...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-'])).join('');

describe('frame reader and assembler robustness', () => {
  it('reassembles valid frames however the bytes are chunked', () => {
    const random = createRandom(0xf4a3);
    for (let round = 0; round < 100; round++) {
      const messages = Array.from({ length: 1 + random.int(5) }, () => random.bytes(1 + random.int(600)));
      const stream = Buffer.concat(messages.map(frame));
      const reader = new FrameReader();
      const seen: Buffer[] = [];
      for (let offset = 0; offset < stream.length;) {
        const size = 1 + random.int(40);
        seen.push(...reader.push(stream.subarray(offset, offset + size)));
        offset += size;
      }
      expect(seen).toEqual(messages);
      expect(reader.pending).toBe(0);
    }
  });

  it('only ever returns frames or throws a plain Error on random bytes', () => {
    const random = createRandom(0x0b17);
    for (let round = 0; round < 300; round++) {
      const reader = new FrameReader();
      try {
        for (let chunk = 0; chunk < 4; chunk++) {
          for (const item of reader.push(random.bytes(random.int(64)))) expect(item.length).toBeGreaterThan(0);
        }
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toBe('Empty frame.');
      }
    }
  });

  it('splits and reassembles random messages, and refuses damaged pieces with its own message', () => {
    const random = createRandom(0xa55e);
    for (let round = 0; round < 40; round++) {
      const message = random.bool(0.2) ? Buffer.alloc(maxPiece * 2 + random.int(50), random.int(256)) : random.bytes(random.int(300));
      const assembler = new Assembler();
      const parts = pieces(message);
      const outputs = parts.map(part => assembler.push(part));
      expect(outputs.slice(0, -1).every(value => value === undefined)).toBe(true);
      expect(outputs.at(-1)!.equals(message)).toBe(true);
    }
    for (let round = 0; round < 300; round++) {
      const assembler = new Assembler();
      try { assembler.push(random.bytes(random.int(20))); } catch (error) {
        expect((error as Error).message).toMatch(/damaged|too large/);
      }
    }
  });
});

describe('protocol parsing robustness', () => {
  const types = ['hello', 'ping', 'folders.list', 'tasks.list', 'fleet.list', 'fleet.start', 'fleet.control', 'task.start',
    'task.send', 'task.act', 'task.get', 'task.stop', 'task.unsubscribe', 'task.subscribe', 'step.decide', 'other'];

  it('parses or throws ProtocolError for random bytes and random request objects', () => {
    const random = createRandom(0x9a75);
    for (let round = 0; round < 400; round++) {
      let raw: Buffer;
      if (round % 4 === 0) raw = random.bytes(random.int(80));
      else {
        const value: Record<string, unknown> = { id: random.pick([0, 1, -1, 1.5, '1', 2 ** 60, random.int(1000)]), type: random.pick(types) };
        for (const key of ['protocol', 'app', 'goal', 'model', 'provider', 'title', 'action', 'task', 'folder', 'prompt', 'text', 'after', 'step', 'approve', 'note', 'confirmRisk']) {
          if (random.bool(0.5)) value[key] = random.json(2);
        }
        raw = Buffer.from(JSON.stringify(round % 4 === 1 ? random.json(3) : value), 'utf8');
        if (round % 7 === 0) raw = random.mutate(raw);
      }
      try {
        const request = parseRequest(raw);
        expect(Number.isSafeInteger(request.id)).toBe(true);
        expect(types).toContain(request.type);
      } catch (error) {
        expect(error).toBeInstanceOf(ProtocolError);
      }
    }
  });

  it('handles deep nesting and invalid UTF-8 as bad requests', () => {
    expect(() => parseRequest(Buffer.from(JSON.stringify({ id: 1, type: 'ping', extra: deeplyNested(400) })))).not.toThrow();
    expect(() => parseRequest(Buffer.from([0x7b, 0xff, 0xfe, 0x7d]))).toThrow(ProtocolError);
  });

  it('round trips pairing codes and rejects damaged ones with an Error', () => {
    const random = createRandom(0x0c0d);
    for (let round = 0; round < 100; round++) {
      const offer = { name: random.unicode(20), key: random.bytes(32), pairing: random.string(16), code: random.string(8),
        hosts: Array.from({ length: random.int(4) }, () => random.string(15)), port: random.int(65536), expires: random.int(2e9) };
      const code = encodeQr(offer);
      const decoded = decodeQr('scan: ' + code + '\n');
      expect(decoded.key.equals(offer.key)).toBe(true);
      expect({ ...decoded, key: undefined, name: undefined }).toEqual({ ...offer, key: undefined, name: undefined });
      const damaged = round % 2 ? qrPrefix + random.string(40) : Buffer.from(random.mutate(Buffer.from(code))).toString('latin1');
      try { decodeQr(damaged); } catch (error) { expect(error).toBeInstanceOf(Error); }
    }
  });
});

describe('phone text privacy robustness', () => {
  it('is idempotent and never leaks a generated token in random text', () => {
    const random = createRandom(0x9817);
    for (let round = 0; round < 400; round++) {
      const token = fakeToken(random);
      const label = random.pick(['', 'Bearer ', 'api_key=', 'password: ', 'client-secret="', 'auth_token:']);
      const text = random.unicode(40) + random.pick([' ', '\n', '(', '"']) + label + token + random.pick([' ', '\n', '', ',']) + random.unicode(40);
      const once = phoneText(text);
      expect(phoneText(once)).toBe(once);
      expect(once).not.toContain(token);
    }
  });

  it('is idempotent on arbitrary unicode and long input', () => {
    const random = createRandom(0x1de0);
    for (let round = 0; round < 300; round++) {
      const text = round % 50 === 0 ? random.unicode(20).repeat(2000) : random.unicode(200);
      const once = phoneText(text);
      expect(phoneText(once)).toBe(once);
    }
  });

  it('never lets a token split across random stream deltas through', () => {
    const random = createRandom(0x5713);
    for (let round = 0; round < 200; round++) {
      const token = fakeToken(random);
      const full = random.string(30) + ' ' + random.pick(['', 'Bearer ', 'password=']) + token + ' ' + random.string(30);
      const stream = new PhoneStream();
      let out = '';
      for (let offset = 0; offset < full.length;) {
        const size = 1 + random.int(6);
        out += stream.push(full.slice(offset, offset + size));
        offset += size;
      }
      out += stream.push('', true);
      expect(out).not.toContain(token);
    }
  });
});
