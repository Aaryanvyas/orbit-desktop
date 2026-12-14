/**
 * A small seeded pseudo-random generator (mulberry32) for repeatable robustness tests.
 * The same seed always produces the same inputs, so a failure can be replayed.
 */
export interface Random {
  next(): number;
  int(max: number): number;
  range(min: number, max: number): number;
  bool(chance?: number): boolean;
  pick<T>(items: readonly T[]): T;
  bytes(length: number): Buffer;
  string(maxLength: number, alphabet?: string): string;
  unicode(maxLength: number): string;
  mutate(input: Uint8Array, count?: number): Buffer;
  truncate(input: Uint8Array): Buffer;
  json(depth?: number): unknown;
}

export function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const printable = Array.from({ length: 95 }, (_, index) => String.fromCharCode(32 + index)).join('');
const awkward = ['\0', '\n', '\r', '\t', '\u0007', '​', '‮', '﻿', '�', '\ud800', '\udfff',
  'é', '中', '\u{1f600}', '\u{1f468}‍\u{1f469}', 'é', '"', "'", '\\', '<', '>', '&', '{', '}', '[', ']'];

export function createRandom(seed: number): Random {
  const next = mulberry32(seed);
  const int = (max: number) => Math.floor(next() * max);
  const random: Random = {
    next,
    int,
    range: (min, max) => min + int(max - min + 1),
    bool: (chance = 0.5) => next() < chance,
    pick: items => items[int(items.length)]!,
    bytes(length) {
      const out = Buffer.alloc(length);
      for (let index = 0; index < length; index++) out[index] = int(256);
      return out;
    },
    string(maxLength, alphabet = printable) {
      let out = '';
      const length = int(maxLength + 1);
      for (let index = 0; index < length; index++) out += alphabet[int(alphabet.length)];
      return out;
    },
    unicode(maxLength) {
      let out = '';
      const length = int(maxLength + 1);
      for (let index = 0; index < length; index++) {
        const roll = next();
        if (roll < 0.6) out += printable[int(printable.length)];
        else if (roll < 0.85) out += awkward[int(awkward.length)];
        else out += String.fromCodePoint(int(0x2ffff));
      }
      return out;
    },
    mutate(input, count = 1 + int(4)) {
      const out = Buffer.from(input);
      if (!out.length) return out;
      for (let index = 0; index < count; index++) {
        const at = int(out.length);
        const roll = next();
        if (roll < 0.5) out[at] = out[at]! ^ (1 << int(8));
        else if (roll < 0.8) out[at] = int(256);
        else out[at] = random.pick([0, 0xff, 0x7f, 0x80]);
      }
      return out;
    },
    truncate(input) {
      return Buffer.from(input.subarray(0, int(input.length + 1)));
    },
    json(depth = 3): unknown {
      const roll = int(depth > 0 ? 9 : 6);
      switch (roll) {
        case 0: return null;
        case 1: return random.bool();
        case 2: return random.pick([0, -1, 1.5, 1e308, -0, Number.MAX_SAFE_INTEGER, 2 ** 53 + 2, 42]);
        case 3: case 4: return random.unicode(12);
        case 5: return random.pick(['', 'id', 'user', 'assistant', 'tool', 'done', 'streaming', '__proto__', 'constructor']);
        case 6: case 7: {
          const out: Record<string, unknown> = {};
          const keys = int(5);
          for (let index = 0; index < keys; index++) out[random.pick(['id', 'title', 'text', 'role', 'messages', 'type', 'status', 'name', random.string(6)])] = random.json(depth - 1);
          return out;
        }
        default: return Array.from({ length: int(4) }, () => random.json(depth - 1));
      }
    },
  };
  return random;
}

/** Nests a value inside arrays and objects many levels deep. */
export function deeplyNested(depth: number, leaf: unknown = 1) {
  let value = leaf;
  for (let index = 0; index < depth; index++) value = index % 2 ? [value] : { a: value };
  return value;
}
