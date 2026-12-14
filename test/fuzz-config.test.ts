import { describe, expect, it } from 'vitest';
import { parseHooks } from '../src/main/hooks';
import { isMcpToolName, mcpDescriptionLimit, mcpToolLimit, parseMcpArguments, qualifyMcpTools, usableSchema } from '../src/main/mcp/names';
import { createRandom, deeplyNested } from './helpers/random';

describe('MCP tool names robustness', () => {
  it('always gives unique, provider-safe names of at most 64 characters', () => {
    const random = createRandom(0x3c90);
    for (let round = 0; round < 100; round++) {
      const servers = Array.from({ length: 1 + random.int(3) }, () => random.unicode(random.bool(0.2) ? 80 : 12));
      const tools = Array.from({ length: random.int(80) }, () => ({
        server: random.pick(servers),
        tool: random.bool(0.3) ? random.pick(['search', 'read', 'x'.repeat(70)]) : random.unicode(20),
        description: random.unicode(random.bool(0.1) ? 600 : 40),
        inputSchema: random.json(2) as Record<string, unknown>,
      }));
      const named = qualifyMcpTools(tools);
      expect(named.length).toBe(Math.min(tools.length, mcpToolLimit));
      expect(new Set(named.map(tool => tool.name)).size).toBe(named.length);
      for (const tool of named) {
        expect(tool.name).toMatch(/^mcp__[A-Za-z0-9_-]+$/);
        expect(tool.name.length).toBeLessThanOrEqual(64);
        expect(isMcpToolName(tool.name)).toBe(true);
        expect(tool.description.length).toBeLessThanOrEqual(mcpDescriptionLimit);
        expect(tool.inputSchema.type).toBe('object');
      }
    }
  });

  it('turns any argument text or value into a plain object', () => {
    const random = createRandom(0xa125);
    for (let round = 0; round < 400; round++) {
      const input = round % 3 === 0 ? random.json(3) : round % 3 === 1 ? JSON.stringify(random.json(3)) : random.unicode(40);
      const parsed = parseMcpArguments(input);
      expect(parsed && typeof parsed === 'object' && !Array.isArray(parsed)).toBe(true);
      const schema = usableSchema(random.json(2));
      expect(schema.type).toBe('object');
    }
    const deep = JSON.stringify(deeplyNested(401));
    expect(JSON.stringify(parseMcpArguments(deep))).toBe(deep);
  });
});

describe('hooks file robustness', () => {
  const hook = (random: ReturnType<typeof createRandom>) => ({
    command: random.pick(['node', 'scripts/check.js', '', ' ', 'a\nb', 'x\0y', random.unicode(10)]),
    ...(random.bool() ? { args: random.bool(0.8) ? Array.from({ length: random.int(4) }, () => random.unicode(6)) : random.json(1) } : {}),
    ...(random.bool() ? { timeout: random.pick([99, 100, 5000, 30000, 30001, 1.5, '5000', null]) } : {}),
  });

  it('accepts valid hooks or throws a plain Error, for random files', () => {
    const random = createRandom(0x400c);
    for (let round = 0; round < 400; round++) {
      let text: string;
      if (round % 4 === 0) text = random.unicode(60);
      else if (round % 4 === 1) text = JSON.stringify(random.json(3));
      else {
        const value: Record<string, unknown> = {};
        for (const event of ['PreToolUse', 'Stop', 'Other']) {
          if (random.bool(0.7)) value[event] = random.bool(0.85) ? Array.from({ length: random.int(10) }, () => hook(random)) : random.json(1);
        }
        text = JSON.stringify(value);
        if (round % 9 === 0) text = random.mutate(Buffer.from(text)).toString('utf8');
      }
      try {
        const hooks = parseHooks(text);
        for (const item of hooks) {
          expect(['PreToolUse', 'Stop']).toContain(item.event);
          expect(item.command.trim()).toBeTruthy();
          expect(item.command).not.toMatch(/[\r\n\0]/);
          expect(Number.isInteger(item.timeout) && item.timeout >= 100 && item.timeout <= 30000).toBe(true);
          expect(item.args.every(arg => typeof arg === 'string' && !arg.includes('\0'))).toBe(true);
        }
        expect(hooks.length).toBeLessThanOrEqual(16);
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect(error).not.toBeInstanceOf(TypeError);
      }
    }
  });
});
