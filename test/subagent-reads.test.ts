import { describe, expect, it } from 'vitest';
import { subAgentAnswer, subAgentNote, subAgentRounds } from '../src/main/subagents';
import { delegateTool } from '../src/main/tools';
import type { Message, ToolCall } from '../src/shared';

const call = (id: string, name: string, args: object): ToolCall => ({ id, name, arguments: JSON.stringify(args) });

describe('sub-agent reads', () => {
  it('answers in one call when no reads are allowed', async () => {
    const seen: (unknown[] | undefined)[] = [];
    const answer = await subAgentAnswer(async (_messages, tools) => { seen.push(tools); return { content: '  Looks fine. ', calls: [] }; },
      'Check it', [], async () => 'never', new AbortController().signal);
    expect(answer).toBe('Looks fine.');
    expect(seen).toEqual([undefined]);
  });

  it('runs allowed reads, returns their output, and refuses anything else', async () => {
    const asked: Message[][] = [];
    const read: string[] = [];
    const replies = [
      { content: 'Looking.', calls: [call('1', 'read_file', { path: 'src/parser.ts' }), call('2', 'write_file', { path: 'x', text: 'y' }), call('3', 'list_files', { path: '.', extra: 1 })] },
      { content: 'The parser drops empty words.', calls: [] },
    ];
    const answer = await subAgentAnswer(async (messages, tools) => {
      asked.push(structuredClone(messages));
      expect(tools?.map(tool => tool.function.name)).toEqual(['list_files', 'read_file']);
      return replies.shift()!;
    }, 'Review the parser', ['list_files', 'read_file'], async (name, params) => { read.push(name + ' ' + params.path); return 'export function parse() {}'; },
    new AbortController().signal);
    expect(answer).toBe('The parser drops empty words.');
    expect(read).toEqual(['read_file src/parser.ts']);
    const results = asked[1].filter(message => message.role === 'tool');
    expect(results.map(message => [message.toolId, message.text])).toEqual([
      ['1', 'export function parse() {}'],
      ['2', 'Unknown or unavailable tool write_file.'],
      ['3', 'The tool call included an unknown argument.'],
    ]);
    expect(asked[1][1]).toMatchObject({ role: 'assistant', text: 'Looking.' });
    expect(asked[1][1].toolCalls?.map(item => item.id)).toEqual(['1', '2', '3']);
  });

  it('stops reading after the round limit and asks for an answer without tools', async () => {
    let calls = 0;
    const answer = await subAgentAnswer(async (_messages, tools) => {
      calls++;
      return tools ? { content: '', calls: [call(String(calls), 'list_files', {})] } : { content: 'Done looking.', calls: [] };
    }, 'Look around', ['list_files'], async () => 'file a.ts', new AbortController().signal);
    expect(answer).toBe('Done looking.');
    expect(calls).toBe(subAgentRounds + 1);
  });

  it('stops when the task is cancelled', async () => {
    const controller = new AbortController();
    await expect(subAgentAnswer(async () => { controller.abort(); return { content: '', calls: [call('1', 'list_files', {})] }; },
      'Look', ['list_files'], async () => 'x', controller.signal)).rejects.toThrow();
  });

  it('tells the main agent what sub-agents can do', () => {
    const agents = [{ name: 'reviewer', description: 'Reviews', body: 'x', source: 'personal' as const }];
    expect(subAgentNote(agents)).toContain('no tools');
    expect(subAgentNote(agents, true)).toContain('can list, read and search the task folder but cannot change anything');
    expect(delegateTool(agents).description).toContain('Sub-agents have no tools.');
    expect(delegateTool(agents, true).description).toContain('cannot change anything');
  });
});
