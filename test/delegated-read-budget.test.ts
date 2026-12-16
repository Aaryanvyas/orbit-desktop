import { describe, expect, it } from 'vitest';
import { activeReviewerLimit, subAgentAnswer, subAgentContextLimit } from '../src/main/subagents';
import type { Message, ToolCall } from '../src/shared';

const call = (id: string, name: string, args: object): ToolCall => ({ id, name, arguments: JSON.stringify(args) });

describe('delegated reader limits', () => {
  it('keeps requests and results balanced under oversized and repeated read calls', async () => {
    const calls = Array.from({ length: 12 }, (_, i) => call(String(i < 2 ? 0 : i), 'list_files', {}));
    const snapshots: Message[][] = [];
    const output = await subAgentAnswer(async (messages, tools) => {
      snapshots.push(structuredClone(messages));
      return snapshots.length === 1 ? { content: '', calls } : { content: tools ? 'Unexpected read' : 'Done.', calls: [] };
    }, 'Review', ['list_files', 'write_file'], async name => {
      expect(name).toBe('list_files');
      return 'x'.repeat(subAgentContextLimit);
    }, new AbortController().signal);
    expect(output).toBe('Done.');
    const transcript = snapshots[1];
    const callsSent = transcript[1].toolCalls!.map(item => item.id);
    const replies = transcript.filter(message => message.role === 'tool');
    expect(callsSent).toHaveLength(7);
    expect(replies.map(message => message.toolId)).toEqual(callsSent);
    expect(replies.filter(message => !message.text.includes('budget is used up')).reduce((length, message) => length + message.text.length, 0))
      .toBeLessThanOrEqual(subAgentContextLimit);
  });

  it('bounds independent reviewers app-wide and frees a slot on Stop', async () => {
    const controllers = Array.from({ length: activeReviewerLimit }, () => new AbortController());
    const runs = controllers.map(controller => subAgentAnswer(async () => new Promise(resolve => {
      controller.signal.addEventListener('abort', () => resolve({ content: 'discarded', calls: [] }), { once: true });
    }), 'Check work', [], async () => 'never', controller.signal));
    const ready = () => subAgentAnswer(async () => ({ content: 'ready', calls: [] }), 'Another task', [], async () => 'never',
      new AbortController().signal);
    const stopped = Promise.allSettled(runs);
    try {
      await expect(ready()).rejects.toThrow('reviewer slots');
      controllers[0].abort();
      await expect(runs[0]).rejects.toMatchObject({ name: 'AbortError' });
      await expect(ready()).resolves.toBe('ready');
    } finally {
      controllers.forEach(controller => controller.abort());
      await stopped;
    }
  });

  it('does not return text after its parent stopped while the model was answering', async () => {
    const parent = new AbortController();
    let finish!: (value: { content: string; calls: ToolCall[] }) => void;
    const pending = subAgentAnswer(async () => new Promise(resolve => { finish = resolve; }), 'In scope', [],
      async () => 'never', parent.signal);
    await Promise.resolve();
    parent.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    finish({ content: 'late output', calls: [] });
  });
});
