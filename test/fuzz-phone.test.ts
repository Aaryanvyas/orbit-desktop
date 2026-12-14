import { describe, expect, it } from 'vitest';
import type { Thread } from '../src/shared';
import {
  chatPrefix, decodeChatBackup, decodePersona, decodePrompts, encodeChatCode, encodePersona, encodePrompts,
  personaPrefix, promptPrefix, validatePersona, validatePrompt,
} from '../src/main/phone';
import { createRandom, deeplyNested } from './helpers/random';

type Random = ReturnType<typeof createRandom>;
const pack = (prefix: string, value: unknown) => prefix + Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
const words = 'abcdefghijklmnopqrstuvwxyz ABC 0123456789 .,!?é中\u{1f600}';

function expectPlainError(work: () => unknown) {
  try { work(); } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    expect(error).not.toBeInstanceOf(RangeError);
  }
}

function damaged(random: Random, valid: string, prefix: string) {
  switch (random.int(5)) {
    case 0: return prefix + random.string(60, 'ABCabc019_-=');
    case 1: return valid.slice(0, random.int(valid.length + 1));
    case 2: return Buffer.from(random.mutate(Buffer.from(valid, 'latin1'))).toString('latin1');
    case 3: return pack(prefix, random.json(4));
    default: return random.unicode(60);
  }
}

describe('share code decoders robustness', () => {
  it('round trips random prompt packs', () => {
    const random = createRandom(0x9401);
    for (let round = 0; round < 150; round++) {
      const prompts = Array.from({ length: 1 + random.int(5) }, () => ({ title: random.string(50, words), text: random.string(300, words) + 'x' }));
      const validated = prompts.map(validatePrompt);
      const unique = [...new Map(validated.map(prompt => [JSON.stringify(prompt), prompt])).values()];
      expect(decodePrompts('Shared prompts: ' + encodePrompts(prompts) + ' end')).toEqual(unique);
    }
  });

  it('round trips random personas, or refuses them with a plain Error', () => {
    const random = createRandom(0x9402);
    let checked = 0;
    for (let round = 0; round < 200; round++) {
      const persona = {
        name: random.string(42, words), tagline: random.string(61, words), greeting: random.string(100, words),
        instructions: random.string(200, words),
        starters: Array.from({ length: random.int(5) }, () => ({ title: random.string(16, words), hint: random.string(41, words),
          prompt: random.string(80, words), icon: random.pick(['idea', 'code', 'bug', 'unknown-icon', ' rocket ']) })),
      };
      let expected;
      try { expected = validatePersona(persona); } catch (error) {
        expect((error as Error).message).toMatch(/shared|starter|persona/i);
        continue;
      }
      expect(decodePersona(encodePersona(persona))).toEqual(expected);
      checked++;
    }
    expect(checked).toBeGreaterThan(40);
  });

  it('round trips random chats into backups', () => {
    const random = createRandom(0x9403);
    for (let round = 0; round < 100; round++) {
      const messages = Array.from({ length: random.int(6) }, (_, index) => ({
        id: 'm' + index, role: random.pick(['user', 'assistant'] as const), text: random.string(80, words) + 'x', status: 'done' as const,
      }));
      const thread = { id: 'chat-' + round, title: random.string(40, words).trim() || 'Title', mode: 'chat', updated: random.int(1e12), messages } as unknown as Thread;
      const [chat] = decodeChatBackup(encodeChatCode(thread));
      expect(chat!.id).toBe(thread.id);
      expect(chat!.title).toBe(thread.title);
      expect(chat!.updated).toBe(thread.updated);
      expect(chat!.messages.map(message => [message.role, message.text])).toEqual(messages.map(message => [message.role, message.text]));
    }
  });

  it('only ever throws a plain Error for damaged, random or hostile codes', () => {
    const random = createRandom(0x9404);
    const prompts = encodePrompts([{ title: 'Title', text: 'Body text' }]);
    const persona = encodePersona({ name: 'Helper', tagline: '', greeting: '', instructions: 'Be brief.', starters: [] });
    const chat = encodeChatCode({ id: 'c', title: 'T', mode: 'chat', updated: 1, messages: [{ id: 'm', role: 'user', text: 'hi', status: 'done' }] } as unknown as Thread);
    for (let round = 0; round < 300; round++) {
      expectPlainError(() => decodePrompts(damaged(random, prompts, promptPrefix)));
      expectPlainError(() => decodePersona(damaged(random, persona, personaPrefix)));
      expectPlainError(() => decodeChatBackup(damaged(random, chat, chatPrefix)));
    }
  });

  it('refuses shaped but wrong payloads with a plain Error', () => {
    const random = createRandom(0x9405);
    for (let round = 0; round < 200; round++) {
      expectPlainError(() => decodePrompts(pack(promptPrefix, { prompts: Array.from({ length: random.int(25) }, () => random.json(2)) })));
      expectPlainError(() => decodePersona(pack(personaPrefix, { name: random.json(1), instructions: random.json(1), starters: random.json(2) })));
      expectPlainError(() => decodeChatBackup(JSON.stringify({ format: 'hydrogen-chat-backup', version: random.pick([1, 2, undefined]),
        conversations: Array.from({ length: random.int(4) }, () => ({ id: random.json(1), title: random.json(1), messages: random.json(2) })) })));
    }
    expectPlainError(() => decodeChatBackup(JSON.stringify({ format: 'hydrogen-chat-backup', conversations: [deeplyNested(2000)] })));
  });
});
