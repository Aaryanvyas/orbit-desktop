import { afterEach, describe, expect, it, vi } from 'vitest';
import { reasoning, streamChat } from '../src/main/provider';
import { efforts } from '../src/preferences';
import { presets, type Connection, type ProviderKind } from '../src/shared';

const kinds = Object.keys(presets) as ProviderKind[];
const base = (kind: ProviderKind, model: string, effort?: Connection['effort']): Connection =>
  ({ id: 'r', kind, name: presets[kind].label, url: 'https://models.example.test/v1', model, effort });

afterEach(() => { vi.unstubAllGlobals(); });

describe('reasoning effort by provider', () => {
  it('sends nothing without an effort for every kind', () => {
    for (const kind of kinds) for (const model of ['o3', 'gpt-5', 'gemini-2.5-pro', 'm']) expect(reasoning(base(kind, model))).toEqual({});
  });

  it('uses the nested reasoning object for OpenRouter and the flat field for local and custom servers', () => {
    for (const effort of efforts) {
      expect(reasoning(base('openrouter', 'any/model', effort))).toEqual({ reasoning: { effort } });
      for (const kind of ['custom', 'lmstudio', 'ollama'] as const) {
        expect(reasoning(base(kind, 'qwen3', effort))).toEqual({ reasoning_effort: effort });
      }
    }
  });

  it('sends effort to OpenAI reasoning models only', () => {
    for (const model of ['o1', 'o3', 'o3-mini', 'o4-mini', 'O3', 'gpt-5', 'gpt-5-mini', 'gpt-5.1', 'gpt-5-nano']) {
      expect(reasoning(base('openai', model, 'high'))).toEqual({ reasoning_effort: 'high' });
    }
    for (const model of ['gpt-4o', 'gpt-4.1', 'o2', 'gpt-5-chat-latest', 'gpt-5-pro', 'o1-pro', 'gpt-50', 'o3x', 'chatgpt-4o-latest']) {
      expect(reasoning(base('openai', model, 'high'))).toEqual({});
    }
  });

  it('sends effort to Gemini 2.5 and 3 models only', () => {
    for (const model of ['gemini-2.5-pro', 'gemini-2.5-flash', 'models/gemini-3-pro-preview']) {
      expect(reasoning(base('google', model, 'low'))).toEqual({ reasoning_effort: 'low' });
    }
    for (const model of ['gemini-2.0-flash', 'gemini-1.5-pro', 'gemma-3']) expect(reasoning(base('google', model, 'low'))).toEqual({});
  });

  it('never sends effort through the Anthropic compatibility route', () => {
    for (const effort of efforts) for (const model of ['claude-opus-4', 'o3', 'gpt-5']) {
      expect(reasoning(base('anthropic', model, effort))).toEqual({});
    }
  });

  it('places the effort fields at the top level of the streamed request', async () => {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return new Response('data: {"choices":[{"delta":{"content":"."},"finish_reason":"stop"}]}\n\n',
        { headers: { 'content-type': 'text/event-stream' } });
    }));
    const signal = new AbortController().signal;
    const message = [{ id: 'm', role: 'user' as const, text: 'q' }];
    await streamChat(base('openrouter', 'a/b', 'medium'), undefined, message, signal, () => {});
    await streamChat(base('openai', 'o4-mini', 'low'), undefined, message, signal, () => {});
    await streamChat(base('openai', 'gpt-4o', 'low'), undefined, message, signal, () => {});
    await streamChat(base('anthropic', 'claude-x', 'high'), undefined, message, signal, () => {});
    expect(bodies[0].reasoning).toEqual({ effort: 'medium' });
    expect(bodies[0]).not.toHaveProperty('reasoning_effort');
    expect(bodies[1].reasoning_effort).toBe('low');
    expect(bodies[1]).not.toHaveProperty('reasoning');
    for (const body of bodies.slice(2)) {
      expect(body).not.toHaveProperty('reasoning');
      expect(body).not.toHaveProperty('reasoning_effort');
    }
  });
});
